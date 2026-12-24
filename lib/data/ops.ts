/**
 * Store operations. Each function takes a *draft* copy of the whole store and
 * mutates it; the repository commits the draft only if the function returns
 * without throwing. That gives every action all-or-nothing behaviour.
 *
 * The seed generator calls these same functions, so seeded history obeys the
 * same rules as live use (ledger, costs, balances, receipt numbers).
 */
import type {
  AccountEntry,
  AccountEntryType,
  AccountKind,
  AuditLog,
  CashUpChannel,
  Currency,
  Customer,
  ExpenseCategory,
  FinancialAccount,
  ID,
  Minor,
  MovementType,
  PaymentMethod,
  Product,
  ProductVariation,
  Purchase,
  Return,
  ReturnCondition,
  ReturnOutcome,
  Sale,
  SaleItem,
  StockMovement,
  StoreData,
  Supplier,
  TillShift,
  User,
} from "@/lib/types";
import { EXPENSE_CATEGORIES } from "@/lib/types";
import { buildCounts, expectedByChannel, needsReason } from "@/lib/domain/cashup";
import { landedUnitCosts, purchasePayableUsd, weightedAverageCost } from "@/lib/domain/costing";
import { convert, formatMoney, methodCurrency, methodIsCash, roundDiv } from "@/lib/domain/money";
import { assertCan, type Permission } from "@/lib/domain/permissions";
import {
  computeTotals,
  formatReceiptNo,
  maxDiscount,
  settle,
  unitPriceFor,
  type CartLine,
  type TenderInput,
} from "@/lib/domain/sale";
import { stockOf } from "@/lib/domain/stock";
import { dayKey } from "@/lib/domain/time";

/** A rule was broken; the message is safe to show to the user. */
export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DomainError";
  }
}

export interface Ctx {
  actor: User;
  /** ISO timestamp of the action. */
  now: string;
  id: () => string;
}

/* ───────────── shared helpers ───────────── */

function must<T>(value: T | undefined | null, message: string): T {
  if (value === undefined || value === null) throw new DomainError(message);
  return value;
}

function guard(ctx: Ctx, permission: Permission) {
  if (!ctx.actor.active) throw new DomainError("This user is inactive.");
  assertCan(ctx.actor.role, permission);
}

function stamp(ctx: Ctx) {
  return { id: ctx.id(), createdAt: ctx.now, updatedAt: ctx.now };
}

export function audit(
  d: StoreData,
  ctx: Ctx,
  action: string,
  entity: string,
  detail: string,
  entityId?: ID,
): void {
  const row: AuditLog = {
    id: ctx.id(),
    userId: ctx.actor.id,
    action,
    entity,
    entityId,
    detail,
    timestamp: ctx.now,
  };
  d.audit.push(row);
}

function currentQty(d: StoreData, variationId: ID): number {
  return stockOf(d.movements, variationId);
}

function pushMovement(
  d: StoreData,
  ctx: Ctx,
  m: {
    variationId: ID;
    type: MovementType;
    quantity: number;
    reference: string;
    sourceId?: ID;
    reason?: string;
  },
): StockMovement {
  const previousQty = currentQty(d, m.variationId);
  const row: StockMovement = {
    id: ctx.id(),
    ...m,
    previousQty,
    resultingQty: previousQty + m.quantity,
    userId: ctx.actor.id,
    timestamp: ctx.now,
  };
  d.movements.push(row);
  return row;
}

function accountByKind(d: StoreData, kind: AccountKind): FinancialAccount {
  return must(
    d.accounts.find((a) => a.kind === kind),
    `No ${kind} account is set up.`,
  );
}

function pushEntry(
  d: StoreData,
  ctx: Ctx,
  e: {
    accountId: ID;
    type: AccountEntryType;
    amount: Minor;
    reference: string;
    sourceId?: ID;
    shiftId?: ID;
  },
): void {
  if (e.amount === 0) return;
  const row: AccountEntry = { id: ctx.id(), ...e, userId: ctx.actor.id, timestamp: ctx.now };
  d.accountEntries.push(row);
}

export function openShiftFor(d: StoreData, userId: ID): TillShift | undefined {
  return d.shifts.find((s) => s.userId === userId && s.status === "open");
}

/** Customer balance in LRD; positive = customer owes the shop, negative = store credit. */
export function customerBalance(d: StoreData, customerId: ID): Minor {
  let b = 0;
  for (const e of d.customerEntries) if (e.customerId === customerId) b += e.amountLrd;
  return b;
}

export function accountBalance(d: StoreData, accountId: ID): Minor {
  let b = 0;
  for (const e of d.accountEntries) if (e.accountId === accountId) b += e.amount;
  return b;
}

export { purchasePayableUsd };

export function supplierBalanceUsd(d: StoreData, supplierId: ID): Minor {
  const s = d.suppliers.find((x) => x.id === supplierId);
  let b = s?.openingBalanceUsd ?? 0;
  for (const p of d.purchases) if (p.supplierId === supplierId) b += purchasePayableUsd(p);
  for (const pay of d.supplierPayments) if (pay.supplierId === supplierId) b -= pay.amountUsd;
  return b;
}

/** Quantity of a sale line already returned (pending or approved). */
export function returnedQty(d: StoreData, saleItemId: ID): number {
  let q = 0;
  for (const r of d.returns) {
    if (r.status === "rejected") continue;
    for (const i of r.items) if (i.saleItemId === saleItemId) q += i.qty;
  }
  return q;
}

/* ───────────── sales ───────────── */

export interface SaleDraft {
  requestId: string;
  saleCurrency: Currency;
  lines: CartLine[];
  discount: Minor;
  customerId?: ID;
  payments: TenderInput[];
}

interface SaleResult {
  sale: Sale;
  /** True when this request id had already been recorded — nothing new was written. */
  duplicate: boolean;
}

export function recordSale(d: StoreData, ctx: Ctx, draft: SaleDraft): SaleResult {
  guard(ctx, "pos.sell");
  if (!draft.requestId) throw new DomainError("Missing request id.");
  const existing = d.sales.find((s) => s.requestId === draft.requestId);
  if (existing) return { sale: existing, duplicate: true };

  const shift = must(openShiftFor(d, ctx.actor.id), "Open your till shift before selling.");

  // Merge repeated variations into one line each.
  const merged = new Map<ID, number>();
  for (const l of draft.lines) {
    if (!Number.isSafeInteger(l.qty) || l.qty <= 0)
      throw new DomainError("Quantities must be whole numbers above zero.");
    merged.set(l.variationId, (merged.get(l.variationId) ?? 0) + l.qty);
  }
  if (merged.size === 0) throw new DomainError("The cart is empty.");
  const lines: CartLine[] = [...merged].map(([variationId, qty]) => ({ variationId, qty }));

  const variations = new Map(d.variations.map((v) => [v.id, v]));
  const products = new Map(d.products.map((p) => [p.id, p]));
  for (const l of lines) {
    const v = must(variations.get(l.variationId), "A cart item no longer exists.");
    const p = must(products.get(v.productId), "A cart item no longer exists.");
    if (!v.active || !p.active)
      throw new DomainError(`${p.name} (${v.size} / ${v.colour}) is not for sale.`);
    const available = currentQty(d, v.id);
    if (l.qty > available && !d.settings.allowOversell) {
      throw new DomainError(
        `Only ${Math.max(0, available)} of ${p.name} · ${v.size} · ${v.colour} in stock — cannot sell ${l.qty}.`,
      );
    }
  }

  const rate = d.settings.currentRate;
  const totals = computeTotals(
    lines,
    (id) => unitPriceFor(variations.get(id)!, draft.saleCurrency),
    draft.discount,
  );
  if (draft.discount < 0) throw new DomainError("Discount cannot be negative.");
  const limitPct = d.settings.discountLimitPct[ctx.actor.role];
  if (draft.discount > maxDiscount(totals.subtotal, limitPct)) {
    throw new DomainError(`Discount is above your limit of ${limitPct}% of the subtotal.`);
  }

  const settlement = settle(totals.total, draft.saleCurrency, rate, draft.payments);
  if (settlement.errors.length) throw new DomainError(settlement.errors[0]);

  const credit = settlement.tenders.filter((t) => t.method === "credit");
  let customer: Customer | undefined;
  if (draft.customerId) {
    customer = must(
      d.customers.find((c) => c.id === draft.customerId),
      "Customer not found.",
    );
  }
  if (credit.length) {
    if (!customer) throw new DomainError("Choose a named customer to sell on credit.");
    const creditLrd = credit.reduce(
      (a, t) => a + convert(t.amountInSaleCurrency, draft.saleCurrency, "LRD", rate),
      0,
    );
    const after = customerBalance(d, customer.id) + creditLrd;
    if (after > customer.creditLimitLrd) {
      throw new DomainError(
        `${customer.name}'s credit limit is ${formatMoney(customer.creditLimitLrd, "LRD")}. This sale would take the balance to ${formatMoney(after, "LRD")}.`,
      );
    }
  }
  for (const t of settlement.tenders) {
    if (
      (t.method === "orange_money" || t.method === "mtn_momo" || t.method === "card") &&
      !t.reference?.trim()
    ) {
      throw new DomainError("Enter the transaction reference for mobile money and card payments.");
    }
  }

  const key = dayKey(ctx.now);
  const seq = (d.counters.receipts[key] ?? 0) + 1;
  d.counters.receipts[key] = seq;
  const saleId = ctx.id();
  const receiptNo = formatReceiptNo(key, seq);

  const items: SaleItem[] = totals.lines.map((l, i) => {
    const v = variations.get(l.variationId)!;
    const p = products.get(v.productId)!;
    return {
      id: ctx.id(),
      variationId: v.id,
      productName: p.name,
      size: v.size,
      colour: v.colour,
      sku: v.sku,
      categoryId: p.categoryId,
      qty: l.qty,
      unitPrice: l.unitPrice,
      unitCostUsd: v.avgCostUsd,
      discount: totals.lineDiscounts[i],
    };
  });

  const sale: Sale = {
    id: saleId,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    receiptNo,
    requestId: draft.requestId,
    cashierId: ctx.actor.id,
    shiftId: shift.id,
    customerId: customer?.id,
    saleCurrency: draft.saleCurrency,
    exchangeRate: rate,
    items,
    subtotal: totals.subtotal,
    discount: totals.discount,
    total: totals.total,
    payments: settlement.tenders.map((t) => ({
      id: ctx.id(),
      method: t.method,
      amount: t.amount,
      currency: t.currency,
      rate,
      amountInSaleCurrency: t.amountInSaleCurrency,
      reference: t.reference?.trim() || undefined,
    })),
    paid: settlement.paid,
    change: settlement.change,
    timestamp: ctx.now,
  };
  d.sales.push(sale);

  for (const item of items) {
    pushMovement(d, ctx, {
      variationId: item.variationId,
      type: "sale",
      quantity: -item.qty,
      reference: receiptNo,
      sourceId: saleId,
    });
  }

  for (const t of sale.payments) {
    if (t.method === "credit") {
      d.customerEntries.push({
        id: ctx.id(),
        customerId: customer!.id,
        type: "credit_sale",
        amountLrd: convert(t.amountInSaleCurrency, draft.saleCurrency, "LRD", rate),
        reference: receiptNo,
        sourceId: saleId,
        userId: ctx.actor.id,
        timestamp: ctx.now,
      });
      continue;
    }
    pushEntry(d, ctx, {
      accountId: accountByKind(d, t.method).id,
      type: "sale_payment",
      amount: t.amount,
      reference: receiptNo,
      sourceId: saleId,
      shiftId: shift.id,
    });
  }
  if (sale.change > 0) {
    pushEntry(d, ctx, {
      accountId: accountByKind(d, draft.saleCurrency === "USD" ? "cash_usd" : "cash_lrd").id,
      type: "change_given",
      amount: -sale.change,
      reference: receiptNo,
      sourceId: saleId,
      shiftId: shift.id,
    });
  }

  audit(
    d,
    ctx,
    "sale.completed",
    "sale",
    `${receiptNo} · ${formatMoney(sale.total, sale.saleCurrency)} · ${items.length} line(s) · rate ${rate / 100}`,
    saleId,
  );
  return { sale, duplicate: false };
}

/* ───────────── till shifts ───────────── */

export function openShift(d: StoreData, ctx: Ctx, floats: { usd: Minor; lrd: Minor }): TillShift {
  guard(ctx, "shift.own");
  if (openShiftFor(d, ctx.actor.id)) throw new DomainError("You already have an open shift.");
  if (floats.usd < 0 || floats.lrd < 0) throw new DomainError("Floats cannot be negative.");
  const shift: TillShift = {
    ...stamp(ctx),
    till: d.settings.till,
    userId: ctx.actor.id,
    openedAt: ctx.now,
    openingFloatUsd: floats.usd,
    openingFloatLrd: floats.lrd,
    status: "open",
  };
  d.shifts.push(shift);
  audit(
    d,
    ctx,
    "shift.opened",
    "shift",
    `Floats ${formatMoney(floats.usd, "USD")} + ${formatMoney(floats.lrd, "LRD")}`,
    shift.id,
  );
  return shift;
}

export interface CountInput {
  counted: Partial<Record<CashUpChannel, Minor>>;
  lrdNotes?: Record<string, number>;
  note?: string;
}

function shiftForCount(d: StoreData, ctx: Ctx, shiftId: ID): TillShift {
  const shift = must(
    d.shifts.find((s) => s.id === shiftId),
    "Shift not found.",
  );
  if (shift.userId !== ctx.actor.id) guard(ctx, "shift.review_all");
  else guard(ctx, "shift.own");
  if (shift.status !== "open") throw new DomainError("This shift is already closed.");
  return shift;
}

export function saveShiftCount(d: StoreData, ctx: Ctx, shiftId: ID, input: CountInput): TillShift {
  const shift = shiftForCount(d, ctx, shiftId);
  const expected = expectedByChannel(shift, d.accounts, d.accountEntries);
  shift.counts = buildCounts(expected, input.counted);
  shift.lrdNotes = input.lrdNotes;
  shift.note = input.note?.trim() || undefined;
  shift.updatedAt = ctx.now;
  audit(d, ctx, "shift.count_saved", "shift", "Count saved (shift still open)", shift.id);
  return shift;
}

export function closeShift(d: StoreData, ctx: Ctx, shiftId: ID, input: CountInput): TillShift {
  const shift = shiftForCount(d, ctx, shiftId);
  const expected = expectedByChannel(shift, d.accounts, d.accountEntries);
  const counts = buildCounts(expected, input.counted);
  const note = input.note?.trim();
  if (needsReason(counts) && !note)
    throw new DomainError("Give a reason for the difference before closing.");
  for (const c of counts) {
    if (c.difference === 0) continue;
    // Bring the money account in line with what was physically counted.
    pushEntry(d, ctx, {
      accountId: accountByKind(d, c.channel).id,
      type: "cashup_difference",
      amount: c.difference,
      reference: `Cash-up ${dayKey(ctx.now)}`,
      sourceId: shift.id,
      shiftId: shift.id,
    });
  }
  shift.counts = counts;
  shift.lrdNotes = input.lrdNotes;
  shift.note = note || undefined;
  shift.closedAt = ctx.now;
  shift.status = "closed";
  shift.updatedAt = ctx.now;
  const diffs = counts
    .filter((c) => c.difference !== 0)
    .map((c) => `${c.channel} ${formatMoney(c.difference, c.currency, { sign: true })}`);
  audit(
    d,
    ctx,
    "shift.closed",
    "shift",
    diffs.length ? `Closed with differences: ${diffs.join(", ")}` : "Closed balanced",
    shift.id,
  );
  return shift;
}

/* ───────────── stock ───────────── */

export interface AdjustmentInput {
  variationId: ID;
  /** Signed change. */
  quantity: number;
  type: Extract<MovementType, "adjustment" | "correction" | "supplier_return">;
  reason: string;
}

export function adjustStock(d: StoreData, ctx: Ctx, input: AdjustmentInput): StockMovement {
  guard(ctx, "stock.adjust");
  if (input.type === "correction" && ctx.actor.role !== "owner" && ctx.actor.role !== "manager") {
    throw new DomainError("Only the owner or a manager can make a manual correction.");
  }
  if (!Number.isSafeInteger(input.quantity) || input.quantity === 0) {
    throw new DomainError("Enter a whole-number change other than zero.");
  }
  if (input.type === "supplier_return" && input.quantity > 0) {
    throw new DomainError("A supplier return takes stock out — use a negative quantity.");
  }
  if (!input.reason.trim()) throw new DomainError("A reason is required for every adjustment.");
  const v = must(
    d.variations.find((x) => x.id === input.variationId),
    "Variation not found.",
  );
  const before = currentQty(d, v.id);
  if (before + input.quantity < 0) {
    throw new DomainError(`Stock cannot go below zero (currently ${before}).`);
  }
  d.counters.adjustments += 1;
  const ref = `ADJ-${String(d.counters.adjustments).padStart(4, "0")}`;
  const m = pushMovement(d, ctx, {
    variationId: v.id,
    type: input.type,
    quantity: input.quantity,
    reference: ref,
    reason: input.reason.trim(),
  });
  audit(
    d,
    ctx,
    `stock.${input.type}`,
    "variation",
    `${ref} ${v.sku}: ${input.quantity > 0 ? "+" : ""}${input.quantity} (${before} → ${m.resultingQty}) — ${input.reason.trim()}`,
    v.id,
  );
  return m;
}

/* ───────────── catalogue ───────────── */

export interface VariationInput {
  id?: ID;
  size: string;
  colour: string;
  colourHex: string;
  sku: string;
  barcode: string;
  priceUsd: Minor;
  priceLrd: Minor;
  active: boolean;
  /** New variations only. */
  openingQty?: number;
  /** New variations only, USD cents. */
  openingCostUsd?: Minor;
}

export interface ProductInput {
  id?: ID;
  name: string;
  sku: string;
  categoryId: ID;
  brand?: string;
  description?: string;
  reorderLevel: number;
  active: boolean;
  /** Leave out to keep the current photo; null removes it. */
  photo?: string | null;
  variations: VariationInput[];
}

/** Largest photo accepted, as data-URL characters (about 225 KB of image). */
export const MAX_PHOTO_CHARS = 300_000;
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

export function saveProduct(d: StoreData, ctx: Ctx, input: ProductInput): Product {
  guard(ctx, "products.edit");
  const name = input.name.trim();
  const sku = input.sku.trim().toUpperCase();
  if (!name) throw new DomainError("Product name is required.");
  if (!sku) throw new DomainError("Product SKU is required.");
  must(
    d.categories.find((c) => c.id === input.categoryId),
    "Choose a category.",
  );
  if (!Number.isSafeInteger(input.reorderLevel) || input.reorderLevel < 0) {
    throw new DomainError("Reorder level must be a whole number, zero or more.");
  }
  if (d.products.some((p) => p.sku === sku && p.id !== input.id)) {
    throw new DomainError(`SKU ${sku} is already used by another product.`);
  }
  if (input.variations.length === 0)
    throw new DomainError("Add at least one size/colour variation.");

  const existing = input.id
    ? must(
        d.products.find((p) => p.id === input.id),
        "Product not found.",
      )
    : undefined;
  const seenSku = new Set<string>();
  const seenCombo = new Set<string>();
  for (const v of input.variations) {
    const vSku = v.sku.trim().toUpperCase();
    if (!v.size.trim() || !v.colour.trim())
      throw new DomainError("Every variation needs a size and a colour.");
    if (!vSku) throw new DomainError("Every variation needs a SKU.");
    const combo = `${v.size.trim().toLowerCase()}|${v.colour.trim().toLowerCase()}`;
    if (seenCombo.has(combo)) throw new DomainError(`${v.size} / ${v.colour} is listed twice.`);
    seenCombo.add(combo);
    if (seenSku.has(vSku)) throw new DomainError(`Variation SKU ${vSku} is listed twice.`);
    seenSku.add(vSku);
    if (d.variations.some((x) => x.sku === vSku && x.id !== v.id)) {
      throw new DomainError(`Variation SKU ${vSku} is already in use.`);
    }
    if (v.barcode && d.variations.some((x) => x.barcode === v.barcode.trim() && x.id !== v.id)) {
      throw new DomainError(`Barcode ${v.barcode} is already in use.`);
    }
    if (
      !Number.isSafeInteger(v.priceUsd) ||
      v.priceUsd <= 0 ||
      !Number.isSafeInteger(v.priceLrd) ||
      v.priceLrd <= 0
    ) {
      throw new DomainError("Every variation needs a USD price and an LRD price above zero.");
    }
    const prev = v.id ? d.variations.find((x) => x.id === v.id) : undefined;
    if (!prev || prev.priceUsd !== v.priceUsd || prev.priceLrd !== v.priceLrd)
      guard(ctx, "prices.edit");
    if (!prev && (v.openingQty ?? 0) > 0) guard(ctx, "costs.view");
  }

  const product: Product = existing ?? {
    ...stamp(ctx),
    name,
    sku,
    categoryId: input.categoryId,
    reorderLevel: 0,
    active: true,
  };
  Object.assign(product, {
    name,
    sku,
    categoryId: input.categoryId,
    brand: input.brand?.trim() || undefined,
    description: input.description?.trim() || undefined,
    reorderLevel: input.reorderLevel,
    active: input.active,
    updatedAt: ctx.now,
  });
  let photoChange: string | undefined;
  if (input.photo === null) {
    if (product.photo) photoChange = "photo removed";
    delete product.photo;
  } else if (input.photo !== undefined && input.photo !== product.photo) {
    if (input.photo.length > MAX_PHOTO_CHARS || !PHOTO_RE.test(input.photo))
      throw new DomainError("That photo could not be used. Choose a JPEG or PNG picture.");
    product.photo = input.photo;
    photoChange = "photo updated";
  }
  if (!existing) d.products.push(product);

  const changes: string[] = [];
  for (const v of input.variations) {
    const prev = v.id
      ? d.variations.find((x) => x.id === v.id && x.productId === product.id)
      : undefined;
    const fields = {
      size: v.size.trim(),
      colour: v.colour.trim(),
      colourHex: v.colourHex,
      sku: v.sku.trim().toUpperCase(),
      barcode: v.barcode.trim(),
      priceUsd: v.priceUsd,
      priceLrd: v.priceLrd,
      active: v.active,
    };
    if (prev) {
      if (prev.priceUsd !== v.priceUsd || prev.priceLrd !== v.priceLrd) {
        changes.push(
          `${prev.sku} price ${formatMoney(prev.priceUsd, "USD")}/${formatMoney(prev.priceLrd, "LRD")} → ${formatMoney(v.priceUsd, "USD")}/${formatMoney(v.priceLrd, "LRD")}`,
        );
      }
      Object.assign(prev, fields, { updatedAt: ctx.now });
      continue;
    }
    const opening = v.openingQty ?? 0;
    if (!Number.isSafeInteger(opening) || opening < 0)
      throw new DomainError("Opening stock must be zero or more.");
    const cost = v.openingCostUsd ?? 0;
    if (opening > 0 && cost <= 0) throw new DomainError("Enter a unit cost for opening stock.");
    const nv: ProductVariation = {
      ...stamp(ctx),
      productId: product.id,
      ...fields,
      avgCostUsd: cost,
    };
    d.variations.push(nv);
    changes.push(`added ${nv.sku}${opening ? ` with opening stock ${opening}` : ""}`);
    if (opening > 0) {
      pushMovement(d, ctx, {
        variationId: nv.id,
        type: "opening",
        quantity: opening,
        reference: "Opening stock",
        reason: "Opening balance",
      });
    }
  }
  if (photoChange) changes.push(photoChange);
  audit(
    d,
    ctx,
    existing ? "product.updated" : "product.created",
    "product",
    `${product.sku} ${product.name}${changes.length ? ` — ${changes.join("; ")}` : ""}`,
    product.id,
  );
  return product;
}

export function addCategory(d: StoreData, ctx: Ctx, name: string) {
  guard(ctx, "categories.manage");
  const n = name.trim();
  if (!n) throw new DomainError("Category name is required.");
  if (d.categories.some((c) => c.name.toLowerCase() === n.toLowerCase()))
    throw new DomainError("That category already exists.");
  const c = { ...stamp(ctx), name: n };
  d.categories.push(c);
  audit(d, ctx, "category.created", "category", n, c.id);
  return c;
}

export function renameCategory(d: StoreData, ctx: Ctx, id: ID, name: string) {
  guard(ctx, "categories.manage");
  const n = name.trim();
  if (!n) throw new DomainError("Category name is required.");
  const c = must(
    d.categories.find((x) => x.id === id),
    "Category not found.",
  );
  if (d.categories.some((x) => x.id !== id && x.name.toLowerCase() === n.toLowerCase()))
    throw new DomainError("That category already exists.");
  audit(d, ctx, "category.renamed", "category", `${c.name} → ${n}`, id);
  c.name = n;
  c.updatedAt = ctx.now;
  return c;
}

/* ───────────── suppliers & purchases ───────────── */

export function saveSupplier(
  d: StoreData,
  ctx: Ctx,
  input: { id?: ID; name: string; contactName: string; phone: string },
): Supplier {
  guard(ctx, "suppliers.manage");
  const name = input.name.trim();
  if (!name) throw new DomainError("Supplier name is required.");
  if (d.suppliers.some((s) => s.name.toLowerCase() === name.toLowerCase() && s.id !== input.id)) {
    throw new DomainError("A supplier with that name already exists.");
  }
  if (input.id) {
    const s = must(
      d.suppliers.find((x) => x.id === input.id),
      "Supplier not found.",
    );
    Object.assign(s, {
      name,
      contactName: input.contactName.trim(),
      phone: input.phone.trim(),
      updatedAt: ctx.now,
    });
    audit(d, ctx, "supplier.updated", "supplier", name, s.id);
    return s;
  }
  const s: Supplier = {
    ...stamp(ctx),
    name,
    contactName: input.contactName.trim(),
    phone: input.phone.trim(),
    openingBalanceUsd: 0,
  };
  d.suppliers.push(s);
  audit(d, ctx, "supplier.created", "supplier", name, s.id);
  return s;
}

export interface PurchaseDraft {
  supplierId: ID;
  invoiceRef: string;
  date: string;
  items: { variationId: ID; qtyOrdered: number; unitCostUsd: Minor }[];
  landedCostUsd: Minor;
}

export function createPurchase(d: StoreData, ctx: Ctx, draft: PurchaseDraft): Purchase {
  guard(ctx, "purchases.create");
  must(
    d.suppliers.find((s) => s.id === draft.supplierId),
    "Choose a supplier.",
  );
  if (!draft.invoiceRef.trim()) throw new DomainError("Enter the supplier invoice or reference.");
  if (draft.items.length === 0) throw new DomainError("Add at least one item.");
  const seen = new Set<ID>();
  for (const i of draft.items) {
    must(
      d.variations.find((v) => v.id === i.variationId),
      "Item not found.",
    );
    if (seen.has(i.variationId))
      throw new DomainError("Each variation can appear only once on a purchase.");
    seen.add(i.variationId);
    if (!Number.isSafeInteger(i.qtyOrdered) || i.qtyOrdered <= 0)
      throw new DomainError("Quantities must be whole numbers above zero.");
    if (!Number.isSafeInteger(i.unitCostUsd) || i.unitCostUsd <= 0)
      throw new DomainError("Unit costs must be above zero.");
  }
  if (!Number.isSafeInteger(draft.landedCostUsd) || draft.landedCostUsd < 0)
    throw new DomainError("Additional costs cannot be negative.");
  const p: Purchase = {
    ...stamp(ctx),
    supplierId: draft.supplierId,
    invoiceRef: draft.invoiceRef.trim(),
    date: draft.date,
    items: draft.items.map((i) => ({ id: ctx.id(), ...i, qtyReceived: 0 })),
    landedCostUsd: draft.landedCostUsd,
    status: "draft",
    createdBy: ctx.actor.id,
  };
  d.purchases.push(p);
  const value = p.items.reduce((a, i) => a + i.qtyOrdered * i.unitCostUsd, 0) + p.landedCostUsd;
  audit(
    d,
    ctx,
    "purchase.created",
    "purchase",
    `${p.invoiceRef} · ${p.items.length} line(s) · ${formatMoney(value, "USD")} (not received — stock unchanged)`,
    p.id,
  );
  return p;
}

/** Confirm goods received. Only these quantities raise stock (MVP rule 3). */
export function receivePurchase(
  d: StoreData,
  ctx: Ctx,
  purchaseId: ID,
  lines: { itemId: ID; qty: number }[],
): Purchase {
  guard(ctx, "purchases.receive");
  const p = must(
    d.purchases.find((x) => x.id === purchaseId),
    "Purchase not found.",
  );
  if (p.status === "received") throw new DomainError("This purchase is already fully received.");
  const toReceive = lines.filter((l) => l.qty !== 0);
  if (toReceive.length === 0)
    throw new DomainError("Enter a received quantity for at least one line.");
  const items = toReceive.map((l) => {
    const item = must(
      p.items.find((i) => i.id === l.itemId),
      "Purchase line not found.",
    );
    if (!Number.isSafeInteger(l.qty) || l.qty < 0)
      throw new DomainError("Received quantities must be whole numbers, zero or more.");
    if (item.qtyReceived + l.qty > item.qtyOrdered) {
      throw new DomainError(
        `Cannot receive more than ordered (${item.qtyOrdered - item.qtyReceived} outstanding).`,
      );
    }
    return { item, qty: l.qty };
  });
  const orderedValue = p.items.reduce((a, i) => a + i.qtyOrdered * i.unitCostUsd, 0);
  const unitCosts = landedUnitCosts(
    items.map((x) => ({ qty: x.qty, unitCost: x.item.unitCostUsd })),
    p.landedCostUsd,
    orderedValue,
  );
  const parts: string[] = [];
  items.forEach(({ item, qty }, idx) => {
    const v = d.variations.find((x) => x.id === item.variationId)!;
    const onHand = currentQty(d, v.id);
    const before = v.avgCostUsd;
    v.avgCostUsd = weightedAverageCost(onHand, v.avgCostUsd, qty, unitCosts[idx]);
    v.updatedAt = ctx.now;
    item.qtyReceived += qty;
    pushMovement(d, ctx, {
      variationId: v.id,
      type: "purchase",
      quantity: qty,
      reference: p.invoiceRef,
      sourceId: p.id,
    });
    parts.push(
      `${v.sku} +${qty} (avg cost ${formatMoney(before, "USD")} → ${formatMoney(v.avgCostUsd, "USD")})`,
    );
  });
  p.status = p.items.every((i) => i.qtyReceived >= i.qtyOrdered)
    ? "received"
    : "partially_received";
  p.updatedAt = ctx.now;
  audit(d, ctx, "purchase.received", "purchase", `${p.invoiceRef}: ${parts.join("; ")}`, p.id);
  return p;
}

export function paySupplier(
  d: StoreData,
  ctx: Ctx,
  input: { supplierId: ID; purchaseId?: ID; amountUsd: Minor; accountId: ID; reference: string },
) {
  guard(ctx, "purchases.pay");
  const s = must(
    d.suppliers.find((x) => x.id === input.supplierId),
    "Supplier not found.",
  );
  const acc = must(
    d.accounts.find((a) => a.id === input.accountId),
    "Choose the account paying.",
  );
  if (acc.currency !== "USD")
    throw new DomainError("Supplier balances are kept in USD — pay from a USD account.");
  if (!Number.isSafeInteger(input.amountUsd) || input.amountUsd <= 0)
    throw new DomainError("Enter an amount above zero.");
  const owed = supplierBalanceUsd(d, s.id);
  if (input.amountUsd > owed)
    throw new DomainError(`That is more than the ${formatMoney(owed, "USD")} owed.`);
  const pay = {
    id: ctx.id(),
    ...input,
    reference: input.reference.trim(),
    userId: ctx.actor.id,
    timestamp: ctx.now,
  };
  d.supplierPayments.push(pay);
  pushEntry(d, ctx, {
    accountId: acc.id,
    type: "supplier_payment",
    amount: -input.amountUsd,
    reference: input.reference.trim() || s.name,
    sourceId: pay.id,
    shiftId: openShiftFor(d, ctx.actor.id)?.id,
  });
  audit(
    d,
    ctx,
    "supplier.paid",
    "supplier",
    `${s.name}: ${formatMoney(input.amountUsd, "USD")} from ${acc.name} — balance now ${formatMoney(owed - input.amountUsd, "USD")}`,
    s.id,
  );
  return pay;
}

/* ───────────── customers ───────────── */

export function saveCustomer(
  d: StoreData,
  ctx: Ctx,
  input: { id?: ID; name: string; phone: string; creditLimitLrd: Minor },
): Customer {
  // A cashier may add a walk-up customer at the till, but only managers set credit limits.
  if (input.id || input.creditLimitLrd > 0) guard(ctx, "customers.manage");
  else guard(ctx, "pos.sell");
  const name = input.name.trim();
  if (!name) throw new DomainError("Customer name is required.");
  if (!Number.isSafeInteger(input.creditLimitLrd) || input.creditLimitLrd < 0)
    throw new DomainError("Credit limit cannot be negative.");
  if (input.id) {
    const c = must(
      d.customers.find((x) => x.id === input.id),
      "Customer not found.",
    );
    if (c.creditLimitLrd !== input.creditLimitLrd) {
      audit(
        d,
        ctx,
        "customer.credit_limit",
        "customer",
        `${c.name}: ${formatMoney(c.creditLimitLrd, "LRD")} → ${formatMoney(input.creditLimitLrd, "LRD")}`,
        c.id,
      );
    }
    Object.assign(c, {
      name,
      phone: input.phone.trim(),
      creditLimitLrd: input.creditLimitLrd,
      updatedAt: ctx.now,
    });
    return c;
  }
  const c: Customer = {
    ...stamp(ctx),
    name,
    phone: input.phone.trim(),
    creditLimitLrd: input.creditLimitLrd,
  };
  d.customers.push(c);
  audit(d, ctx, "customer.created", "customer", name, c.id);
  return c;
}

export function recordCustomerPayment(
  d: StoreData,
  ctx: Ctx,
  input: { customerId: ID; amountLrd: Minor; accountId: ID; reference: string },
) {
  guard(ctx, "customers.manage");
  const c = must(
    d.customers.find((x) => x.id === input.customerId),
    "Customer not found.",
  );
  const acc = must(
    d.accounts.find((a) => a.id === input.accountId),
    "Choose where the money went.",
  );
  if (acc.currency !== "LRD")
    throw new DomainError("Customer accounts are kept in LRD — receive into an LRD account.");
  if (!Number.isSafeInteger(input.amountLrd) || input.amountLrd <= 0)
    throw new DomainError("Enter an amount above zero.");
  const owed = customerBalance(d, c.id);
  if (input.amountLrd > owed)
    throw new DomainError(`That is more than the ${formatMoney(Math.max(0, owed), "LRD")} owed.`);
  const entryId = ctx.id();
  d.customerEntries.push({
    id: entryId,
    customerId: c.id,
    type: "payment",
    amountLrd: -input.amountLrd,
    reference: input.reference.trim() || "Payment",
    userId: ctx.actor.id,
    timestamp: ctx.now,
  });
  pushEntry(d, ctx, {
    accountId: acc.id,
    type: "customer_payment",
    amount: input.amountLrd,
    reference: `${c.name} credit payment`,
    sourceId: entryId,
    shiftId: openShiftFor(d, ctx.actor.id)?.id,
  });
  audit(
    d,
    ctx,
    "customer.payment",
    "customer",
    `${c.name} paid ${formatMoney(input.amountLrd, "LRD")} into ${acc.name}`,
    c.id,
  );
}

/* ───────────── returns ───────────── */

export interface ReturnDraft {
  saleId: ID;
  items: { saleItemId: ID; qty: number }[];
  reason: string;
  outcome: ReturnOutcome;
  refundMethod?: PaymentMethod;
  customerId?: ID;
}

export function createReturn(d: StoreData, ctx: Ctx, draft: ReturnDraft): Return {
  guard(ctx, "returns.create");
  const sale = must(
    d.sales.find((s) => s.id === draft.saleId),
    "Original sale not found.",
  );
  if (!draft.reason.trim()) throw new DomainError("Give the reason for the return.");
  const lines = draft.items.filter((i) => i.qty > 0);
  if (lines.length === 0) throw new DomainError("Choose at least one item to return.");
  const items = lines.map((l) => {
    const si = must(
      sale.items.find((x) => x.id === l.saleItemId),
      "Item is not on this sale.",
    );
    if (!Number.isSafeInteger(l.qty)) throw new DomainError("Quantities must be whole numbers.");
    const left = si.qty - returnedQty(d, si.id);
    if (l.qty > left)
      throw new DomainError(
        `Only ${left} of ${si.productName} (${si.size} / ${si.colour}) can still be returned.`,
      );
    const lineNet = si.unitPrice * si.qty - si.discount;
    return {
      id: ctx.id(),
      saleItemId: si.id,
      variationId: si.variationId,
      qty: l.qty,
      value: roundDiv(lineNet * l.qty, si.qty),
      unitCostUsd: si.unitCostUsd,
    };
  });
  const customerId = draft.customerId ?? sale.customerId;
  if (draft.outcome !== "refund" && !customerId) {
    throw new DomainError("Store credit and exchanges need a named customer to hold the credit.");
  }
  if (customerId)
    must(
      d.customers.find((c) => c.id === customerId),
      "Customer not found.",
    );
  if (draft.outcome === "refund") {
    const m = must(draft.refundMethod, "Choose how the refund is paid.");
    if (m === "credit" || methodCurrency(m, sale.saleCurrency) !== sale.saleCurrency) {
      throw new DomainError(`Refund in ${sale.saleCurrency}, the currency of the original sale.`);
    }
  }
  d.counters.returns += 1;
  const r: Return = {
    ...stamp(ctx),
    returnNo: `RT-${String(d.counters.returns).padStart(4, "0")}`,
    saleId: sale.id,
    currency: sale.saleCurrency,
    exchangeRate: sale.exchangeRate,
    items,
    reason: draft.reason.trim(),
    condition: "sellable",
    outcome: draft.outcome,
    refundMethod: draft.outcome === "refund" ? draft.refundMethod : undefined,
    customerId,
    status: "pending",
    requestedBy: ctx.actor.id,
    timestamp: ctx.now,
  };
  d.returns.push(r);
  const value = items.reduce((a, i) => a + i.value, 0);
  audit(
    d,
    ctx,
    "return.requested",
    "return",
    `${r.returnNo} against ${sale.receiptNo} · ${formatMoney(value, r.currency)} · ${r.outcome} — awaiting inspection`,
    r.id,
  );
  return r;
}

/**
 * Approve or reject a return after inspection. Stock comes back only on approval and
 * only when the goods are sellable (MVP rule 4). Money moves only on approval.
 */
export function decideReturn(
  d: StoreData,
  ctx: Ctx,
  returnId: ID,
  decision: { approve: boolean; condition: ReturnCondition; note: string },
): Return {
  guard(ctx, "returns.approve");
  const r = must(
    d.returns.find((x) => x.id === returnId),
    "Return not found.",
  );
  if (r.status !== "pending") throw new DomainError("This return has already been decided.");
  if (!decision.note.trim()) throw new DomainError("Record what the inspection found.");
  r.status = decision.approve ? "approved" : "rejected";
  r.condition = decision.condition;
  r.inspectionNote = decision.note.trim();
  r.approvedBy = ctx.actor.id;
  r.decidedAt = ctx.now;
  r.updatedAt = ctx.now;
  if (!decision.approve) {
    audit(d, ctx, "return.rejected", "return", `${r.returnNo}: ${r.inspectionNote}`, r.id);
    return r;
  }
  if (decision.condition === "sellable") {
    for (const i of r.items) {
      pushMovement(d, ctx, {
        variationId: i.variationId,
        type: "return",
        quantity: i.qty,
        reference: r.returnNo,
        sourceId: r.id,
        reason: r.reason,
      });
    }
  }
  const value = r.items.reduce((a, i) => a + i.value, 0);
  if (r.outcome === "refund") {
    const method = r.refundMethod!;
    pushEntry(d, ctx, {
      accountId: accountByKind(d, method as AccountKind).id,
      type: "refund",
      amount: -value,
      reference: r.returnNo,
      sourceId: r.id,
      shiftId: openShiftFor(d, ctx.actor.id)?.id,
    });
  } else {
    d.customerEntries.push({
      id: ctx.id(),
      customerId: r.customerId!,
      type: "store_credit",
      amountLrd: -convert(value, r.currency, "LRD", r.exchangeRate),
      reference: r.returnNo,
      sourceId: r.id,
      userId: ctx.actor.id,
      timestamp: ctx.now,
    });
  }
  audit(
    d,
    ctx,
    "return.approved",
    "return",
    `${r.returnNo}: ${r.outcome} ${formatMoney(value, r.currency)} · ${decision.condition === "sellable" ? "restocked" : "damaged — not restocked"} · ${r.inspectionNote}`,
    r.id,
  );
  return r;
}

/* ───────────── expenses ───────────── */

export function recordExpense(
  d: StoreData,
  ctx: Ctx,
  input: {
    date: string;
    category: ExpenseCategory;
    description: string;
    amount: Minor;
    accountId: ID;
  },
) {
  guard(ctx, "expenses.manage");
  if (!EXPENSE_CATEGORIES.includes(input.category))
    throw new DomainError("Choose an expense category.");
  if (!input.description.trim()) throw new DomainError("Describe the expense.");
  const acc = must(
    d.accounts.find((a) => a.id === input.accountId),
    "Choose how it was paid.",
  );
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0)
    throw new DomainError("Enter an amount above zero.");
  const e = {
    ...stamp(ctx),
    date: input.date,
    category: input.category,
    description: input.description.trim(),
    amount: input.amount,
    currency: acc.currency,
    exchangeRate: d.settings.currentRate,
    method: (acc.kind === "bank" ? "card" : acc.kind) as PaymentMethod,
    accountId: acc.id,
    userId: ctx.actor.id,
  };
  d.expenses.push(e);
  pushEntry(d, ctx, {
    accountId: acc.id,
    type: "expense",
    amount: -input.amount,
    reference: `${input.category}: ${e.description}`,
    sourceId: e.id,
    shiftId: methodIsCash(acc.kind as PaymentMethod)
      ? openShiftFor(d, ctx.actor.id)?.id
      : undefined,
  });
  audit(
    d,
    ctx,
    "expense.recorded",
    "expense",
    `${input.category} · ${formatMoney(input.amount, acc.currency)} from ${acc.name} — ${e.description}`,
    e.id,
  );
  return e;
}

/* ───────────── settings & users ───────────── */

export function setExchangeRate(d: StoreData, ctx: Ctx, rate: number) {
  guard(ctx, "settings.manage");
  if (!Number.isSafeInteger(rate) || rate < 1000 || rate > 100_000) {
    throw new DomainError("Enter a rate between 10.00 and 1,000.00 LRD per USD.");
  }
  const before = d.settings.currentRate;
  d.settings.currentRate = rate;
  d.exchangeRates.push({ id: ctx.id(), effectiveAt: ctx.now, usdToLrd: rate, setBy: ctx.actor.id });
  audit(
    d,
    ctx,
    "settings.exchange_rate",
    "settings",
    `1 USD = ${(before / 100).toFixed(2)} → ${(rate / 100).toFixed(2)} LRD (past sales keep their own rate)`,
  );
}

export function updateSettings(
  d: StoreData,
  ctx: Ctx,
  patch: Partial<
    Pick<
      StoreData["settings"],
      | "name"
      | "slogan"
      | "address"
      | "phones"
      | "receiptFooter"
      | "returnPolicy"
      | "allowOversell"
      | "discountLimitPct"
    >
  >,
) {
  guard(ctx, "settings.manage");
  if (patch.name !== undefined && !patch.name.trim())
    throw new DomainError("Business name is required.");
  if (patch.discountLimitPct) {
    for (const v of Object.values(patch.discountLimitPct)) {
      if (!Number.isInteger(v) || v < 0 || v > 100)
        throw new DomainError("Discount limits must be 0–100%.");
    }
  }
  const changed = Object.keys(patch).filter(
    (k) =>
      JSON.stringify(patch[k as keyof typeof patch]) !==
      JSON.stringify(d.settings[k as keyof typeof patch]),
  );
  Object.assign(d.settings, patch);
  if (changed.length)
    audit(d, ctx, "settings.updated", "settings", `Changed: ${changed.join(", ")}`);
}

export function setUserActive(d: StoreData, ctx: Ctx, userId: ID, active: boolean) {
  guard(ctx, "settings.manage");
  const u = must(
    d.users.find((x) => x.id === userId),
    "User not found.",
  );
  if (u.id === ctx.actor.id && !active) throw new DomainError("You cannot deactivate yourself.");
  u.active = active;
  u.updatedAt = ctx.now;
  audit(
    d,
    ctx,
    active ? "user.activated" : "user.deactivated",
    "user",
    `${u.name} (${u.role})`,
    u.id,
  );
}

export function resetUserPin(d: StoreData, ctx: Ctx, userId: ID, pin: string) {
  guard(ctx, "settings.manage");
  if (!/^\d{4,6}$/.test(pin)) throw new DomainError("A PIN is 4 to 6 digits.");
  const u = must(
    d.users.find((x) => x.id === userId),
    "User not found.",
  );
  u.pin = pin;
  u.updatedAt = ctx.now;
  audit(d, ctx, "user.pin_reset", "user", `PIN reset for ${u.name}`, u.id);
}

/** For roles listed in the settings screen. */

/* ───────────── transfers & owner capital (never income or expense) ───────────── */

export function transferBetweenAccounts(
  d: StoreData,
  ctx: Ctx,
  input: { fromId: ID; toId: ID; amount: Minor; reference: string },
) {
  guard(ctx, "settings.manage");
  const from = must(
    d.accounts.find((a) => a.id === input.fromId),
    "Choose the account to move money from.",
  );
  const to = must(
    d.accounts.find((a) => a.id === input.toId),
    "Choose the account to move money to.",
  );
  if (from.id === to.id) throw new DomainError("Choose two different accounts.");
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0)
    throw new DomainError("Enter an amount above zero.");
  const received = convert(input.amount, from.currency, to.currency, d.settings.currentRate);
  const ref = input.reference.trim() || `Transfer ${from.name} → ${to.name}`;
  const id = ctx.id();
  pushEntry(d, ctx, {
    accountId: from.id,
    type: "transfer",
    amount: -input.amount,
    reference: ref,
    sourceId: id,
  });
  pushEntry(d, ctx, {
    accountId: to.id,
    type: "transfer",
    amount: received,
    reference: ref,
    sourceId: id,
  });
  audit(
    d,
    ctx,
    "account.transfer",
    "account",
    `${formatMoney(input.amount, from.currency)} ${from.name} → ${formatMoney(received, to.currency)} ${to.name}`,
  );
}

export function recordOwnerCapital(
  d: StoreData,
  ctx: Ctx,
  input: { accountId: ID; amount: Minor; reference: string },
) {
  guard(ctx, "settings.manage");
  const acc = must(
    d.accounts.find((a) => a.id === input.accountId),
    "Choose the account.",
  );
  if (!Number.isSafeInteger(input.amount) || input.amount === 0)
    throw new DomainError("Enter an amount (negative for a withdrawal).");
  pushEntry(d, ctx, {
    accountId: acc.id,
    type: "owner_capital",
    amount: input.amount,
    reference: input.reference.trim() || (input.amount > 0 ? "Owner capital in" : "Owner drawing"),
  });
  audit(
    d,
    ctx,
    input.amount > 0 ? "account.capital_in" : "account.capital_out",
    "account",
    `${formatMoney(input.amount, acc.currency, { sign: true })} ${acc.name}`,
  );
}
