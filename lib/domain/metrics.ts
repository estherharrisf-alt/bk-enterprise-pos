/**
 * Dashboard and report calculations. Pure functions over the store.
 *
 * Reporting currency: every record is converted at the rate stored on that
 * record (sale, return, expense), so changing today's rate never changes a
 * past figure. Stock value is at weighted-average cost in USD; in LRD view it
 * is converted at the current rate (it is a value "now").
 *
 * Definitions (MVP §4):
 *   gross sales      = Σ sale subtotals
 *   sales            = Σ sale totals (after discounts)
 *   net sales        = sales − approved returns (by approval date)
 *   COGS             = Σ qty × cost-at-sale − cost of returns put back into stock
 *   gross profit     = net sales − COGS
 *   net op. result   = gross profit − operating expenses
 * Transfers and owner capital never appear in any of these.
 */
import type { Currency, ID, Minor, PaymentMethod, RateHundredths, StoreData } from "@/lib/types";
import { purchasePayableUsd } from "./costing";
import { convert, METHOD_LABEL } from "./money";
import { stockLevels, stockStatus } from "./stock";
import {
  addDays,
  dayKey,
  formatShortDay,
  inRange,
  previousRange,
  startOfDay,
  type DateRange,
} from "./time";

type Conv = (amount: Minor, currency: Currency, rate: RateHundredths) => Minor;
const conv =
  (to: Currency): Conv =>
  (amount, currency, rate) =>
    convert(amount, currency, to, rate);

export interface PeriodFigures {
  transactions: number;
  units: number;
  grossSales: Minor;
  discounts: Minor;
  sales: Minor;
  returns: Minor;
  netSales: Minor;
  cogs: Minor;
  grossProfit: Minor;
  expenses: Minor;
  netOperating: Minor;
  /** Goods received into stock, at purchase cost. */
  purchasesReceived: Minor;
}

export function periodFigures(d: StoreData, range: DateRange, currency: Currency): PeriodFigures {
  const c = conv(currency);
  const f: PeriodFigures = {
    transactions: 0,
    units: 0,
    grossSales: 0,
    discounts: 0,
    sales: 0,
    returns: 0,
    netSales: 0,
    cogs: 0,
    grossProfit: 0,
    expenses: 0,
    netOperating: 0,
    purchasesReceived: 0,
  };
  for (const s of d.sales) {
    if (!inRange(s.timestamp, range)) continue;
    f.transactions += 1;
    f.grossSales += c(s.subtotal, s.saleCurrency, s.exchangeRate);
    f.discounts += c(s.discount, s.saleCurrency, s.exchangeRate);
    f.sales += c(s.total, s.saleCurrency, s.exchangeRate);
    for (const i of s.items) {
      f.units += i.qty;
      f.cogs += c(i.qty * i.unitCostUsd, "USD", s.exchangeRate);
    }
  }
  for (const r of d.returns) {
    if (r.status !== "approved" || !r.decidedAt || !inRange(r.decidedAt, range)) continue;
    f.returns += c(
      r.items.reduce((a, i) => a + i.value, 0),
      r.currency,
      r.exchangeRate,
    );
    if (r.condition === "sellable") {
      f.cogs -= c(
        r.items.reduce((a, i) => a + i.qty * i.unitCostUsd, 0),
        "USD",
        r.exchangeRate,
      );
    }
  }
  for (const e of d.expenses) {
    if (inRange(e.date, range)) f.expenses += c(e.amount, e.currency, e.exchangeRate);
  }
  const purchaseCost = new Map<ID, Minor>();
  for (const p of d.purchases)
    for (const i of p.items) purchaseCost.set(`${p.id}:${i.variationId}`, i.unitCostUsd);
  for (const m of d.movements) {
    if (m.type !== "purchase" || !m.sourceId || !inRange(m.timestamp, range)) continue;
    const unit = purchaseCost.get(`${m.sourceId}:${m.variationId}`) ?? 0;
    f.purchasesReceived += c(m.quantity * unit, "USD", d.settings.currentRate);
  }
  f.netSales = f.sales - f.returns;
  f.grossProfit = f.netSales - f.cogs;
  f.netOperating = f.grossProfit - f.expenses;
  return f;
}

export interface StockSummary {
  units: number;
  valueAtCost: Minor;
  variations: number;
  low: number;
  out: number;
}

function stockSummary(d: StoreData, currency: Currency): StockSummary {
  const levels = stockLevels(d.movements);
  const products = new Map(d.products.map((p) => [p.id, p]));
  const s: StockSummary = { units: 0, valueAtCost: 0, variations: 0, low: 0, out: 0 };
  let valueUsd = 0;
  for (const v of d.variations) {
    const p = products.get(v.productId);
    if (!p || !p.active || !v.active) continue;
    const q = levels.get(v.id) ?? 0;
    s.variations += 1;
    s.units += Math.max(0, q);
    valueUsd += Math.max(0, q) * v.avgCostUsd;
    const st = stockStatus(q, p.reorderLevel);
    if (st === "low") s.low += 1;
    if (st === "out") s.out += 1;
  }
  s.valueAtCost = convert(valueUsd, "USD", currency, d.settings.currentRate);
  return s;
}

/** Category groups used by the dashboard donut (mock-up). */
const CATEGORY_GROUPS: { label: string; categories: string[] }[] = [
  { label: "Shirts & T-shirts", categories: ["shirts", "t-shirts"] },
  { label: "Jeans & trousers", categories: ["jeans", "trousers"] },
  { label: "Shoes & sneakers", categories: ["shoes", "sneakers"] },
  { label: "Accessories", categories: ["accessories"] },
  { label: "Slippers", categories: ["slippers"] },
];

export interface CategorySlice {
  label: string;
  amount: Minor;
  /** Whole-number share 0–100; shares add to 100 when there are sales. */
  pct: number;
}

function categoryMix(d: StoreData, range: DateRange, currency: Currency): CategorySlice[] {
  const c = conv(currency);
  const catName = new Map(d.categories.map((x) => [x.id, x.name.toLowerCase()]));
  const groups = [...CATEGORY_GROUPS.map((g) => g.label), "Other"];
  const amounts = new Map<string, Minor>(groups.map((g) => [g, 0]));
  for (const s of d.sales) {
    if (!inRange(s.timestamp, range)) continue;
    for (const i of s.items) {
      const name = catName.get(i.categoryId) ?? "";
      const g = CATEGORY_GROUPS.find((x) => x.categories.includes(name))?.label ?? "Other";
      amounts.set(
        g,
        amounts.get(g)! + c(i.unitPrice * i.qty - i.discount, s.saleCurrency, s.exchangeRate),
      );
    }
  }
  const total = [...amounts.values()].reduce((a, b) => a + b, 0);
  const slices = groups
    .map((label) => ({ label, amount: amounts.get(label)! }))
    .filter((s) => s.label !== "Other" || s.amount > 0);
  // Largest-remainder percentages so the legend adds to exactly 100.
  const raw = slices.map((s) => (total > 0 ? (s.amount * 100) / total : 0));
  const pcts = raw.map(Math.floor);
  let left = total > 0 ? 100 - pcts.reduce((a, b) => a + b, 0) : 0;
  raw
    .map((r, i) => ({ i, rem: r - Math.floor(r) }))
    .sort((a, b) => b.rem - a.rem)
    .forEach(({ i }) => {
      if (left > 0) {
        pcts[i] += 1;
        left -= 1;
      }
    });
  return slices.map((s, i) => ({ ...s, pct: pcts[i] }));
}

export interface DailyPoint {
  day: string;
  label: string;
  netSales: Minor;
  transactions: number;
}

/** Net sales per business day for the `days` days ending on the last day of `range`. */
function dailySeries(d: StoreData, end: Date, days: number, currency: Currency): DailyPoint[] {
  const c = conv(currency);
  const lastDay = startOfDay(new Date(end.getTime() - 1));
  const first = addDays(lastDay, -(days - 1));
  const points: DailyPoint[] = [];
  const index = new Map<string, DailyPoint>();
  for (let i = 0; i < days; i++) {
    const t = addDays(first, i).toISOString();
    const p = { day: dayKey(t), label: formatShortDay(t), netSales: 0, transactions: 0 };
    points.push(p);
    index.set(p.day, p);
  }
  for (const s of d.sales) {
    const p = index.get(dayKey(s.timestamp));
    if (!p) continue;
    p.netSales += c(s.total, s.saleCurrency, s.exchangeRate);
    p.transactions += 1;
  }
  for (const r of d.returns) {
    if (r.status !== "approved" || !r.decidedAt) continue;
    const p = index.get(dayKey(r.decidedAt));
    if (p)
      p.netSales -= c(
        r.items.reduce((a, i) => a + i.value, 0),
        r.currency,
        r.exchangeRate,
      );
  }
  return points;
}

export interface ReorderItem {
  variationId: ID;
  productId: ID;
  productName: string;
  sku: string;
  size: string;
  colour: string;
  stock: number;
  reorderLevel: number;
  status: "low" | "out";
}

export function reorderList(d: StoreData): ReorderItem[] {
  const levels = stockLevels(d.movements);
  const products = new Map(d.products.map((p) => [p.id, p]));
  const out: ReorderItem[] = [];
  for (const v of d.variations) {
    const p = products.get(v.productId);
    if (!p || !p.active || !v.active) continue;
    const q = levels.get(v.id) ?? 0;
    const st = stockStatus(q, p.reorderLevel);
    if (st === "ok") continue;
    out.push({
      variationId: v.id,
      productId: p.id,
      productName: p.name,
      sku: v.sku,
      size: v.size,
      colour: v.colour,
      stock: q,
      reorderLevel: p.reorderLevel,
      status: st,
    });
  }
  return out.sort((a, b) => a.stock - b.stock || a.productName.localeCompare(b.productName));
}

export interface DashboardMetrics {
  currency: Currency;
  range: { from: string; to: string };
  current: PeriodFigures;
  previous: PeriodFigures;
  today: PeriodFigures;
  stock: StockSummary;
  daily: DailyPoint[];
  categories: CategorySlice[];
  reorder: ReorderItem[];
  topSellers: TopSeller[];
  recentSales: {
    id: ID;
    receiptNo: string;
    timestamp: string;
    itemsLabel: string;
    total: Minor;
    currency: Currency;
    paymentLabel: string;
    isCredit: boolean;
    cashierName: string;
  }[];
  accounts: { id: ID; name: string; currency: Currency; balance: Minor }[];
  owedByCustomersLrd: Minor;
  owedToSuppliersUsd: Minor;
}

export interface TopSeller {
  productId: ID;
  productName: string;
  /** The variation sold most, used to picture the product in that colour. */
  variationId: ID;
  units: number;
  /** Net of line discounts, each sale converted at its own rate. */
  sales: Minor;
}

/** Best-selling products in the range, by units sold. */
function topSellers(d: StoreData, range: DateRange, currency: Currency, n = 4): TopSeller[] {
  const productOf = new Map(d.variations.map((v) => [v.id, v.productId]));
  const rows = new Map<ID, TopSeller & { byVariation: Map<ID, number> }>();
  for (const s of d.sales) {
    if (!inRange(s.timestamp, range)) continue;
    for (const i of s.items) {
      const productId = productOf.get(i.variationId);
      if (!productId) continue;
      const row = rows.get(productId) ?? {
        productId,
        productName: i.productName,
        variationId: i.variationId,
        units: 0,
        sales: 0,
        byVariation: new Map<ID, number>(),
      };
      row.units += i.qty;
      row.sales += convert(
        i.unitPrice * i.qty - i.discount,
        s.saleCurrency,
        currency,
        s.exchangeRate,
      );
      row.byVariation.set(i.variationId, (row.byVariation.get(i.variationId) ?? 0) + i.qty);
      rows.set(productId, row);
    }
  }
  return [...rows.values()]
    .sort((a, b) => b.units - a.units || b.sales - a.sales)
    .slice(0, n)
    .map(({ byVariation, ...r }) => ({
      ...r,
      variationId: [...byVariation].sort((a, b) => b[1] - a[1])[0][0],
    }));
}

export function paymentLabel(methods: PaymentMethod[], customerName?: string): string {
  const unique = [...new Set(methods)];
  if (unique.length === 1 && unique[0] === "credit")
    return `Credit${customerName ? ` · ${customerName}` : ""}`;
  if (unique.length === 2 && unique.includes("cash_usd") && unique.includes("cash_lrd"))
    return "Cash USD + LRD";
  return unique
    .map((m) =>
      (m === "cash_usd" || m === "cash_lrd") && unique.length > 1 ? "Cash" : METHOD_LABEL[m],
    )
    .join(" + ");
}

export function dashboardMetrics(
  d: StoreData,
  range: DateRange,
  currency: Currency,
  now: Date,
): DashboardMetrics {
  const todayRange = { from: startOfDay(now), to: addDays(startOfDay(now), 1) };
  const users = new Map(d.users.map((u) => [u.id, u.name]));
  const customers = new Map(d.customers.map((c) => [c.id, c.name]));
  const recent = d.sales
    .filter((s) => inRange(s.timestamp, range))
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 6)
    .map((s) => {
      const units = s.items.reduce((a, i) => a + i.qty, 0);
      const names = [...new Set(s.items.map((i) => i.productName.split(" ").slice(-1)[0]))];
      return {
        id: s.id,
        receiptNo: s.receiptNo,
        timestamp: s.timestamp,
        itemsLabel: `${units} item${units === 1 ? "" : "s"} · ${names.slice(0, 3).join(", ")}`,
        total: s.total,
        currency: s.saleCurrency,
        paymentLabel: paymentLabel(
          s.payments.map((p) => p.method),
          s.customerId ? customers.get(s.customerId) : undefined,
        ),
        isCredit: s.payments.some((p) => p.method === "credit"),
        cashierName: users.get(s.cashierId) ?? "—",
      };
    });

  const balances = new Map<ID, Minor>();
  for (const e of d.accountEntries)
    balances.set(e.accountId, (balances.get(e.accountId) ?? 0) + e.amount);

  let owedByCustomers = 0;
  const custBal = new Map<ID, Minor>();
  for (const e of d.customerEntries)
    custBal.set(e.customerId, (custBal.get(e.customerId) ?? 0) + e.amountLrd);
  for (const b of custBal.values()) if (b > 0) owedByCustomers += b;

  let owedToSuppliers = 0;
  for (const s of d.suppliers) owedToSuppliers += s.openingBalanceUsd;
  for (const p of d.purchases) owedToSuppliers += purchasePayableUsd(p);
  for (const pay of d.supplierPayments) owedToSuppliers -= pay.amountUsd;

  return {
    currency,
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    current: periodFigures(d, range, currency),
    previous: periodFigures(d, previousRange(range), currency),
    today: periodFigures(d, todayRange, currency),
    stock: stockSummary(d, currency),
    daily: dailySeries(d, range.to, 30, currency),
    categories: categoryMix(d, range, currency),
    reorder: reorderList(d),
    topSellers: topSellers(d, range, currency),
    recentSales: recent,
    accounts: d.accounts.map((a) => ({
      id: a.id,
      name: a.name,
      currency: a.currency,
      balance: balances.get(a.id) ?? 0,
    })),
    owedByCustomersLrd: owedByCustomers,
    owedToSuppliersUsd: owedToSuppliers,
  };
}

/** Percentage change, one decimal, or null when there is no base to compare with. */
export function pctChange(current: Minor, previous: Minor): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) * 1000) / previous) / 10;
}

/** Margin as a percentage with one decimal. */
export function marginPct(profit: Minor, sales: Minor): number | null {
  if (sales <= 0) return null;
  return Math.round((profit * 1000) / sales) / 10;
}
