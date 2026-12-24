/**
 * Report tables (MVP §3.10). Each report is built from the store for a date
 * range and a reporting currency, and can be exported as CSV. Totals rows use
 * the same definitions as the dashboard so the two always reconcile.
 */
import type { Currency, Minor, PaymentMethod, StoreData } from "@/lib/types";
import { purchasePayableUsd } from "./costing";
import { convert, formatPlain, METHOD_LABEL, roundDiv, toInputValue } from "./money";
import { periodFigures, reorderList } from "./metrics";
import { ROLE_LABEL } from "./permissions";
import { stockLevels, stockStatus } from "./stock";
import { dayKey, formatDate, formatDateTime, inRange, type DateRange } from "./time";

export type ReportKind =
  | "sales_daily"
  | "sales_by_product"
  | "sales_by_category"
  | "sales_by_cashier"
  | "sales_by_payment"
  | "stock_current"
  | "stock_low"
  | "stock_movements"
  | "stock_adjustments"
  | "purchases"
  | "supplier_balances"
  | "expenses_by_category"
  | "expenses_list"
  | "profit";

export const REPORT_GROUPS: {
  group: string;
  reports: { kind: ReportKind; label: string; usesRange: boolean }[];
}[] = [
  {
    group: "Sales",
    reports: [
      { kind: "sales_daily", label: "Daily sales", usesRange: true },
      { kind: "sales_by_product", label: "Sales by product", usesRange: true },
      { kind: "sales_by_category", label: "Sales by category", usesRange: true },
      { kind: "sales_by_cashier", label: "Sales by cashier", usesRange: true },
      { kind: "sales_by_payment", label: "Sales by payment method", usesRange: true },
    ],
  },
  {
    group: "Inventory",
    reports: [
      { kind: "stock_current", label: "Current stock & valuation", usesRange: false },
      { kind: "stock_low", label: "Low & out of stock", usesRange: false },
      { kind: "stock_movements", label: "Stock movement history", usesRange: true },
      { kind: "stock_adjustments", label: "Damaged & adjusted stock", usesRange: true },
    ],
  },
  {
    group: "Purchases & expenses",
    reports: [
      { kind: "purchases", label: "Purchase history", usesRange: true },
      { kind: "supplier_balances", label: "Supplier balances", usesRange: false },
      { kind: "expenses_by_category", label: "Expenses by category", usesRange: true },
      { kind: "expenses_list", label: "Expense list", usesRange: true },
    ],
  },
  { group: "Profit", reports: [{ kind: "profit", label: "Profit summary", usesRange: true }] },
];

export type CellKind = "text" | "int" | "money";

export interface ReportColumn {
  key: string;
  label: string;
  kind: CellKind;
  /** Money columns: currency of the values. */
  currency?: Currency;
}

export type ReportRow = Record<string, string | number>;

export interface ReportTable {
  kind: ReportKind;
  title: string;
  note?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  totals?: ReportRow;
}

const money = (key: string, label: string, currency: Currency): ReportColumn => ({
  key,
  label,
  kind: "money",
  currency,
});
const int = (key: string, label: string): ReportColumn => ({ key, label, kind: "int" });
const text = (key: string, label: string): ReportColumn => ({ key, label, kind: "text" });

function totalsOf(rows: ReportRow[], columns: ReportColumn[], labelKey: string): ReportRow {
  const t: ReportRow = { [labelKey]: "Total" };
  for (const c of columns) {
    if (c.kind === "text" || c.key === labelKey) continue;
    t[c.key] = rows.reduce(
      (a, r) => a + (typeof r[c.key] === "number" ? (r[c.key] as number) : 0),
      0,
    );
  }
  return t;
}

export function buildReport(
  d: StoreData,
  kind: ReportKind,
  range: DateRange,
  currency: Currency,
): ReportTable {
  const cv = (amount: Minor, from: Currency, rate: number) => convert(amount, from, currency, rate);
  const users = new Map(d.users.map((u) => [u.id, u]));
  const cats = new Map(d.categories.map((c) => [c.id, c.name]));
  const salesIn = d.sales.filter((s) => inRange(s.timestamp, range));
  const rateNote = `Amounts in ${currency}; each record converted at its own stored rate.`;

  switch (kind) {
    case "sales_daily": {
      const byDay = new Map<string, ReportRow>();
      const row = (day: string) => {
        let r = byDay.get(day);
        if (!r) {
          r = {
            day,
            transactions: 0,
            units: 0,
            gross: 0,
            discount: 0,
            sales: 0,
            returns: 0,
            net: 0,
            cogs: 0,
            profit: 0,
          };
          byDay.set(day, r);
        }
        return r;
      };
      const add = (r: ReportRow, k: string, v: number) => (r[k] = (r[k] as number) + v);
      for (const s of salesIn) {
        const r = row(dayKey(s.timestamp));
        add(r, "transactions", 1);
        add(
          r,
          "units",
          s.items.reduce((a, i) => a + i.qty, 0),
        );
        add(r, "gross", cv(s.subtotal, s.saleCurrency, s.exchangeRate));
        add(r, "discount", cv(s.discount, s.saleCurrency, s.exchangeRate));
        add(r, "sales", cv(s.total, s.saleCurrency, s.exchangeRate));
        for (const i of s.items) add(r, "cogs", cv(i.qty * i.unitCostUsd, "USD", s.exchangeRate));
      }
      for (const rt of d.returns) {
        if (rt.status !== "approved" || !rt.decidedAt || !inRange(rt.decidedAt, range)) continue;
        const r = row(dayKey(rt.decidedAt));
        add(
          r,
          "returns",
          cv(
            rt.items.reduce((a, i) => a + i.value, 0),
            rt.currency,
            rt.exchangeRate,
          ),
        );
        if (rt.condition === "sellable") {
          add(
            r,
            "cogs",
            -cv(
              rt.items.reduce((a, i) => a + i.qty * i.unitCostUsd, 0),
              "USD",
              rt.exchangeRate,
            ),
          );
        }
      }
      const rows = [...byDay.values()].sort((a, b) => String(a.day).localeCompare(String(b.day)));
      for (const r of rows) {
        r.net = (r.sales as number) - (r.returns as number);
        r.profit = (r.net as number) - (r.cogs as number);
      }
      const columns = [
        text("day", "Date"),
        int("transactions", "Sales"),
        int("units", "Units"),
        money("gross", "Gross", currency),
        money("discount", "Discounts", currency),
        money("sales", "Sales", currency),
        money("returns", "Returns", currency),
        money("net", "Net sales", currency),
        money("cogs", "COGS", currency),
        money("profit", "Gross profit", currency),
      ];
      return {
        kind,
        title: "Daily sales",
        note: rateNote,
        columns,
        rows,
        totals: totalsOf(rows, columns, "day"),
      };
    }

    case "sales_by_product":
    case "sales_by_category":
    case "sales_by_cashier": {
      const groups = new Map<string, ReportRow>();
      for (const s of salesIn) {
        for (const i of s.items) {
          const key =
            kind === "sales_by_product"
              ? `${i.productName}`
              : kind === "sales_by_category"
                ? (cats.get(i.categoryId) ?? "—")
                : (users.get(s.cashierId)?.name ?? "—");
          let r = groups.get(key);
          if (!r) {
            r = { name: key, units: 0, sales: 0, cogs: 0, profit: 0 };
            if (kind === "sales_by_cashier")
              r.role = ROLE_LABEL[users.get(s.cashierId)?.role ?? "cashier"];
            groups.set(key, r);
          }
          const net = cv(i.unitPrice * i.qty - i.discount, s.saleCurrency, s.exchangeRate);
          const cogs = cv(i.qty * i.unitCostUsd, "USD", s.exchangeRate);
          r.units = (r.units as number) + i.qty;
          r.sales = (r.sales as number) + net;
          r.cogs = (r.cogs as number) + cogs;
          r.profit = (r.profit as number) + net - cogs;
        }
      }
      if (kind === "sales_by_cashier") {
        for (const s of salesIn) {
          const r = groups.get(users.get(s.cashierId)?.name ?? "—")!;
          r.transactions = ((r.transactions as number) ?? 0) + 1;
        }
      }
      const rows = [...groups.values()].sort((a, b) => (b.sales as number) - (a.sales as number));
      const label =
        kind === "sales_by_product"
          ? "Product"
          : kind === "sales_by_category"
            ? "Category"
            : "Cashier";
      const columns = [
        text("name", label),
        ...(kind === "sales_by_cashier"
          ? [text("role", "Role"), int("transactions", "Sales")]
          : []),
        int("units", "Units"),
        money("sales", "Sales (after discount)", currency),
        money("cogs", "COGS", currency),
        money("profit", "Gross profit", currency),
      ];
      return {
        kind,
        title:
          kind === "sales_by_product"
            ? "Sales by product"
            : kind === "sales_by_category"
              ? "Sales by category"
              : "Sales by cashier",
        note: `${rateNote} Before returns.`,
        columns,
        rows,
        totals: totalsOf(rows, columns, "name"),
      };
    }

    case "sales_by_payment": {
      const methods: PaymentMethod[] = [
        "cash_usd",
        "cash_lrd",
        "orange_money",
        "mtn_momo",
        "card",
        "credit",
      ];
      const rows: ReportRow[] = methods.map((m) => ({
        method: METHOD_LABEL[m],
        count: 0,
        received: 0,
        receivedCurrency: "",
        value: 0,
      }));
      const changeRow: ReportRow = {
        method: "Change given (cash)",
        count: 0,
        received: 0,
        receivedCurrency: "",
        value: 0,
      };
      for (const s of salesIn) {
        for (const p of s.payments) {
          const r = rows[methods.indexOf(p.method)];
          r.count = (r.count as number) + 1;
          r.value =
            (r.value as number) + cv(p.amountInSaleCurrency, s.saleCurrency, s.exchangeRate);
          // Own-currency total; credit can be either currency so it is shown converted only.
          if (p.method !== "credit") {
            r.received = (r.received as number) + p.amount;
            r.receivedCurrency = p.currency;
          }
        }
        if (s.change > 0) {
          changeRow.count = (changeRow.count as number) + 1;
          changeRow.value =
            (changeRow.value as number) - cv(s.change, s.saleCurrency, s.exchangeRate);
        }
      }
      for (const r of rows) {
        r.received = r.receivedCurrency
          ? formatPlain(r.received as number, r.receivedCurrency as Currency)
          : "—";
      }
      changeRow.received = "—";
      const all = [...rows, changeRow];
      const columns = [
        text("method", "Method"),
        int("count", "Payments"),
        text("receivedCurrency", "Own currency"),
        text("received", "Received (own currency)"),
        money("value", `Value in ${currency}`, currency),
      ];
      const totals: ReportRow = {
        method: "Total = sales",
        value: all.reduce((a, r) => a + (r.value as number), 0),
      };
      return {
        kind,
        title: "Sales by payment method",
        note: `${rateNote} Payments less change equals total sales.`,
        columns,
        rows: all,
        totals,
      };
    }

    case "stock_current": {
      const levels = stockLevels(d.movements);
      const prods = new Map(d.products.map((p) => [p.id, p]));
      const rows: ReportRow[] = d.variations
        .filter((v) => v.active && prods.get(v.productId)?.active)
        .map((v) => {
          const p = prods.get(v.productId)!;
          const q = levels.get(v.id) ?? 0;
          return {
            product: p.name,
            category: cats.get(p.categoryId) ?? "—",
            sku: v.sku,
            size: v.size,
            colour: v.colour,
            stock: q,
            status: stockStatus(q, p.reorderLevel),
            avgCost: v.avgCostUsd,
            value: Math.max(0, q) * v.avgCostUsd,
            retail: Math.max(0, q) * v.priceUsd,
          };
        })
        .sort(
          (a, b) =>
            String(a.product).localeCompare(String(b.product)) ||
            String(a.sku).localeCompare(String(b.sku)),
        );
      const columns = [
        text("product", "Product"),
        text("category", "Category"),
        text("sku", "SKU"),
        text("size", "Size"),
        text("colour", "Colour"),
        int("stock", "In stock"),
        text("status", "Status"),
        money("avgCost", "Avg cost", "USD"),
        money("value", "Value at cost", "USD"),
        money("retail", "Value at USD price", "USD"),
      ];
      const totals = totalsOf(rows, columns, "product");
      delete totals.avgCost;
      return {
        kind,
        title: "Current stock & valuation",
        note: "As of now. Cost is weighted average, in USD.",
        columns,
        rows,
        totals,
      };
    }

    case "stock_low": {
      const rows: ReportRow[] = reorderList(d).map((r) => ({
        product: r.productName,
        sku: r.sku,
        size: r.size,
        colour: r.colour,
        stock: r.stock,
        reorder: r.reorderLevel,
        status: r.status === "out" ? "Out of stock" : "Low",
      }));
      return {
        kind,
        title: "Low & out of stock",
        note: "As of now. Low = at or below the product's reorder level.",
        columns: [
          text("product", "Product"),
          text("sku", "SKU"),
          text("size", "Size"),
          text("colour", "Colour"),
          int("stock", "In stock"),
          int("reorder", "Reorder level"),
          text("status", "Status"),
        ],
        rows,
      };
    }

    case "stock_movements":
    case "stock_adjustments": {
      const vars = new Map(d.variations.map((v) => [v.id, v]));
      const prods = new Map(d.products.map((p) => [p.id, p]));
      const rows: ReportRow[] = d.movements
        .filter((m) => inRange(m.timestamp, range))
        .filter(
          (m) =>
            kind === "stock_movements" ||
            ["adjustment", "correction", "supplier_return"].includes(m.type),
        )
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        .map((m) => {
          const v = vars.get(m.variationId);
          return {
            when: formatDateTime(m.timestamp),
            product: (v && prods.get(v.productId)?.name) ?? "—",
            sku: v?.sku ?? "",
            type: m.type.replace("_", " "),
            qty: m.quantity,
            before: m.previousQty,
            after: m.resultingQty,
            reference: m.reference,
            reason: m.reason ?? "",
            user: users.get(m.userId)?.name ?? "—",
          };
        });
      return {
        kind,
        title: kind === "stock_movements" ? "Stock movement history" : "Damaged & adjusted stock",
        columns: [
          text("when", "When"),
          text("product", "Product"),
          text("sku", "SKU"),
          text("type", "Type"),
          int("qty", "Change"),
          int("before", "Before"),
          int("after", "After"),
          text("reference", "Reference"),
          text("reason", "Reason"),
          text("user", "By"),
        ],
        rows,
      };
    }

    case "purchases": {
      const rows: ReportRow[] = d.purchases
        .filter((p) => inRange(p.date, range))
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((p) => {
          const paid = d.supplierPayments
            .filter((x) => x.purchaseId === p.id)
            .reduce((a, x) => a + x.amountUsd, 0);
          return {
            date: formatDate(p.date),
            supplier: d.suppliers.find((s) => s.id === p.supplierId)?.name ?? "—",
            ref: p.invoiceRef,
            status: p.status.replace("_", " "),
            ordered: p.items.reduce((a, i) => a + i.qtyOrdered, 0),
            received: p.items.reduce((a, i) => a + i.qtyReceived, 0),
            value: p.items.reduce((a, i) => a + i.qtyOrdered * i.unitCostUsd, 0) + p.landedCostUsd,
            payable: purchasePayableUsd(p),
            paid,
          };
        });
      const columns = [
        text("date", "Date"),
        text("supplier", "Supplier"),
        text("ref", "Invoice / ref"),
        text("status", "Status"),
        int("ordered", "Units ordered"),
        int("received", "Units received"),
        money("value", "Order value", "USD"),
        money("payable", "Owed for received", "USD"),
        money("paid", "Paid against it", "USD"),
      ];
      return {
        kind,
        title: "Purchase history",
        note: "USD. Only received quantities raise stock or create a supplier balance.",
        columns,
        rows,
        totals: totalsOf(rows, columns, "date"),
      };
    }

    case "supplier_balances": {
      const rows: ReportRow[] = d.suppliers.map((s) => {
        const ps = d.purchases.filter((p) => p.supplierId === s.id);
        const payable = ps.reduce((a, p) => a + purchasePayableUsd(p), 0);
        const paid = d.supplierPayments
          .filter((x) => x.supplierId === s.id)
          .reduce((a, x) => a + x.amountUsd, 0);
        return {
          supplier: s.name,
          contact: `${s.contactName} · ${s.phone}`,
          opening: s.openingBalanceUsd,
          received: payable,
          paid,
          balance: s.openingBalanceUsd + payable - paid,
        };
      });
      const columns = [
        text("supplier", "Supplier"),
        text("contact", "Contact"),
        money("opening", "Opening", "USD"),
        money("received", "Goods received", "USD"),
        money("paid", "Paid", "USD"),
        money("balance", "Balance owed", "USD"),
      ];
      return {
        kind,
        title: "Supplier balances",
        note: "As of now, USD.",
        columns,
        rows,
        totals: totalsOf(rows, columns, "supplier"),
      };
    }

    case "expenses_by_category":
    case "expenses_list": {
      const exps = d.expenses
        .filter((e) => inRange(e.date, range))
        .sort((a, b) => b.date.localeCompare(a.date));
      if (kind === "expenses_list") {
        const rows: ReportRow[] = exps.map((e) => ({
          date: formatDate(e.date),
          category: e.category,
          description: e.description,
          original: formatPlain(e.amount, e.currency) + ` ${e.currency}`,
          paidFrom: d.accounts.find((a) => a.id === e.accountId)?.name ?? "—",
          value: cv(e.amount, e.currency, e.exchangeRate),
          user: users.get(e.userId)?.name ?? "—",
        }));
        const columns = [
          text("date", "Date"),
          text("category", "Category"),
          text("description", "Description"),
          text("original", "Amount paid"),
          text("paidFrom", "Paid from"),
          money("value", `In ${currency}`, currency),
          text("user", "Recorded by"),
        ];
        return {
          kind,
          title: "Expense list",
          note: rateNote,
          columns,
          rows,
          totals: totalsOf(rows, columns, "date"),
        };
      }
      const byCat = new Map<string, ReportRow>();
      for (const e of exps) {
        const r = byCat.get(e.category) ?? { category: e.category, count: 0, value: 0 };
        r.count = (r.count as number) + 1;
        r.value = (r.value as number) + cv(e.amount, e.currency, e.exchangeRate);
        byCat.set(e.category, r);
      }
      const rows = [...byCat.values()].sort((a, b) => (b.value as number) - (a.value as number));
      const columns = [
        text("category", "Category"),
        int("count", "Entries"),
        money("value", `Total in ${currency}`, currency),
      ];
      return {
        kind,
        title: "Expenses by category",
        note: rateNote,
        columns,
        rows,
        totals: totalsOf(rows, columns, "category"),
      };
    }

    case "profit": {
      const f = periodFigures(d, range, currency);
      const rows: ReportRow[] = [
        { line: "Gross sales (before discounts)", amount: f.grossSales },
        { line: "Less discounts", amount: -f.discounts },
        { line: "Sales", amount: f.sales },
        { line: "Less approved returns", amount: -f.returns },
        { line: "Net sales", amount: f.netSales },
        { line: "Less cost of goods sold", amount: -f.cogs },
        { line: "Gross profit", amount: f.grossProfit },
        { line: "Less operating expenses", amount: -f.expenses },
        { line: "Net operating result", amount: f.netOperating },
      ];
      return {
        kind,
        title: "Profit summary",
        note: `${rateNote} Owner capital and transfers between accounts are excluded.`,
        columns: [text("line", "Line"), money("amount", currency, currency)],
        rows,
      };
    }
  }
}

/** CSV with a header row. Money is written as plain decimals with no symbols. */
export function toCsv(table: ReportTable): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const cell = (row: ReportRow, c: ReportColumn) => {
    const v = row[c.key];
    if (v === undefined) return "";
    if (c.kind === "money" && typeof v === "number") {
      return c.currency === "USD"
        ? toInputValue(Math.abs(v), "USD").replace(/^/, v < 0 ? "-" : "")
        : String(v);
    }
    return String(v);
  };
  const header = table.columns.map((c) =>
    esc(c.kind === "money" ? `${c.label} (${c.currency})` : c.label),
  );
  const lines = [header.join(",")];
  for (const r of table.rows) lines.push(table.columns.map((c) => esc(cell(r, c))).join(","));
  if (table.totals) lines.push(table.columns.map((c) => esc(cell(table.totals!, c))).join(","));
  return lines.join("\n") + "\n";
}

/* ───────── headline figures and chart for the reports screen ───────── */

export interface ReportHighlight {
  label: string;
  value: number;
  kind: "money" | "int" | "pct";
  currency?: Currency;
}

export interface ReportChart {
  type: "trend" | "bars";
  title: string;
  labelKey: string;
  valueKey: string;
  currency: Currency;
}

export interface ReportInsights {
  highlights: ReportHighlight[];
  chart?: ReportChart;
}

/**
 * The few figures worth showing above a report, and the chart that fits it.
 * Everything is read from the report's own rows and totals, so the headline
 * always matches the table and the CSV.
 */
export function reportInsights(t: ReportTable): ReportInsights {
  const col = (key: string) => t.columns.find((c) => c.key === key);
  const cur = (key: string): Currency => col(key)?.currency ?? "USD";
  const num = (v: string | number | undefined) => (typeof v === "number" ? v : 0);
  const total = (key: string) =>
    t.totals && typeof t.totals[key] === "number"
      ? (t.totals[key] as number)
      : t.rows.reduce((a, r) => a + num(r[key]), 0);
  const money = (label: string, key: string): ReportHighlight => ({
    label,
    value: total(key),
    kind: "money",
    currency: cur(key),
  });
  const int = (label: string, value: number): ReportHighlight => ({ label, value, kind: "int" });
  const margin = (profit: number, sales: number): ReportHighlight => ({
    label: "Margin",
    value: sales > 0 ? Math.round((profit * 1000) / sales) / 10 : 0,
    kind: "pct",
  });
  const bars = (title: string, labelKey: string, valueKey: string): ReportChart => ({
    type: "bars",
    title,
    labelKey,
    valueKey,
    currency: cur(valueKey),
  });

  switch (t.kind) {
    case "sales_daily": {
      const sales = total("transactions");
      return {
        highlights: [
          money("Net sales", "net"),
          int("Sales", sales),
          {
            label: "Average sale",
            value: sales > 0 ? roundDiv(total("sales"), sales) : 0,
            kind: "money",
            currency: cur("sales"),
          },
          money("Returns", "returns"),
        ],
        chart: {
          type: "trend",
          title: "Net sales by day",
          labelKey: "day",
          valueKey: "net",
          currency: cur("net"),
        },
      };
    }
    case "sales_by_product":
    case "sales_by_category":
    case "sales_by_cashier": {
      const what =
        t.kind === "sales_by_product"
          ? "products"
          : t.kind === "sales_by_category"
            ? "categories"
            : "cashiers";
      return {
        highlights: [
          money("Sales", "sales"),
          money("Gross profit", "profit"),
          margin(total("profit"), total("sales")),
          int("Units sold", total("units")),
        ],
        chart: bars(`Top ${what} by sales`, "name", "sales"),
      };
    }
    case "sales_by_payment":
      return {
        highlights: [money("Received", "value"), int("Payments", total("count"))],
        chart: bars("Value by payment method", "method", "value"),
      };
    case "stock_current":
      return {
        highlights: [
          int("Units in stock", total("stock")),
          money("Value at cost", "value"),
          money("Value at USD price", "retail"),
          int("Variations", t.rows.length),
        ],
      };
    case "stock_low": {
      const out = t.rows.filter((r) => r.status === "Out of stock").length;
      return {
        highlights: [
          int("Need attention", t.rows.length),
          int("Out of stock", out),
          int("Low", t.rows.length - out),
        ],
      };
    }
    case "stock_movements":
    case "stock_adjustments":
      return {
        highlights: [
          int("Movements", t.rows.length),
          int(
            "Units in",
            t.rows.reduce((a, r) => a + Math.max(0, num(r.qty)), 0),
          ),
          int(
            "Units out",
            t.rows.reduce((a, r) => a + Math.max(0, -num(r.qty)), 0),
          ),
        ],
      };
    case "purchases":
      return {
        highlights: [
          money("Ordered", "value"),
          money("Owed for received goods", "payable"),
          int("Purchases", t.rows.length),
        ],
      };
    case "supplier_balances":
      return {
        highlights: [money("Owed to suppliers", "balance"), money("Paid", "paid")],
        chart: bars("Balance owed by supplier", "supplier", "balance"),
      };
    case "expenses_by_category":
      return {
        highlights: [money("Expenses", "value"), int("Entries", total("count"))],
        chart: bars("Expenses by category", "category", "value"),
      };
    case "expenses_list":
      return { highlights: [money("Expenses", "value"), int("Entries", t.rows.length)] };
    case "profit": {
      const line = (name: string) => num(t.rows.find((r) => r.line === name)?.amount);
      const c = cur("amount");
      const m = (label: string, value: number): ReportHighlight => ({
        label,
        value,
        kind: "money",
        currency: c,
      });
      return {
        highlights: [
          m("Net sales", line("Net sales")),
          m("Gross profit", line("Gross profit")),
          margin(line("Gross profit"), line("Net sales")),
          m("Net operating result", line("Net operating result")),
        ],
      };
    }
  }
}
