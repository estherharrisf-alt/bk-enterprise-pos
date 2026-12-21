import type { Currency, Minor, PaymentMethod, ProductVariation, RateHundredths } from "@/lib/types";
import { allocate } from "./costing";
import { convert, methodCurrency, methodIsCash, roundDiv } from "./money";

export interface CartLine {
  variationId: string;
  qty: number;
}

export interface PricedLine extends CartLine {
  unitPrice: Minor;
  lineTotal: Minor;
}

export function unitPriceFor(
  v: Pick<ProductVariation, "priceUsd" | "priceLrd">,
  currency: Currency,
) {
  return currency === "USD" ? v.priceUsd : v.priceLrd;
}

export interface SaleTotals {
  lines: PricedLine[];
  subtotal: Minor;
  discount: Minor;
  total: Minor;
  /** Discount share per line, same order as `lines`; adds up to `discount`. */
  lineDiscounts: Minor[];
}

/** Totals for a cart in one currency. Discount is clamped to [0, subtotal]. */
export function computeTotals(
  lines: readonly CartLine[],
  priceOf: (variationId: string) => Minor,
  discount: Minor,
): SaleTotals {
  const priced = lines.map((l) => {
    const unitPrice = priceOf(l.variationId);
    return { ...l, unitPrice, lineTotal: unitPrice * l.qty };
  });
  const subtotal = priced.reduce((a, l) => a + l.lineTotal, 0);
  const d = Math.max(0, Math.min(discount, subtotal));
  return {
    lines: priced,
    subtotal,
    discount: d,
    total: subtotal - d,
    lineDiscounts: allocate(
      d,
      priced.map((l) => l.lineTotal),
    ),
  };
}

/** Largest discount allowed for a role limit given as a whole percentage. */
export function maxDiscount(subtotal: Minor, limitPct: number): Minor {
  if (limitPct >= 100) return subtotal;
  return Math.floor((subtotal * limitPct) / 100);
}

/** A percentage discount, rounded to the nearest minor unit. */
export function percentDiscount(subtotal: Minor, pct: number): Minor {
  return roundDiv(subtotal * Math.round(pct * 100), 10_000);
}

export interface TenderInput {
  method: PaymentMethod;
  amount: Minor;
  reference?: string;
}

export interface Tender extends TenderInput {
  currency: Currency;
  amountInSaleCurrency: Minor;
}

export interface Settlement {
  tenders: Tender[];
  paid: Minor;
  /** Still to pay, ≥ 0. */
  due: Minor;
  /** Cash handed back in the sale currency, ≥ 0. */
  change: Minor;
  /** Problems that block completing the sale. Empty means it can complete. */
  errors: string[];
}

/**
 * Work out what has been paid, what is still due and the change.
 * Rules (MVP §3.6, prompt rule 10):
 *  - each payment is converted to the sale currency at the sale's stored rate;
 *  - the sale completes only when payments cover the total;
 *  - only cash can be over-tendered, and change is given in the sale currency
 *    and can never exceed the cash tendered.
 */
export function settle(
  total: Minor,
  saleCurrency: Currency,
  rate: RateHundredths,
  inputs: readonly TenderInput[],
): Settlement {
  const errors: string[] = [];
  const tenders: Tender[] = inputs.map((t) => {
    const currency = methodCurrency(t.method, saleCurrency);
    return {
      ...t,
      currency,
      amountInSaleCurrency: convert(t.amount, currency, saleCurrency, rate),
    };
  });
  for (const t of tenders) {
    if (!Number.isSafeInteger(t.amount) || t.amount <= 0)
      errors.push("Each payment must be more than zero.");
  }
  const paid = tenders.reduce((a, t) => a + t.amountInSaleCurrency, 0);
  const nonCash = tenders.filter((t) => !methodIsCash(t.method));
  const nonCashTotal = nonCash.reduce((a, t) => a + t.amountInSaleCurrency, 0);
  const cashTotal = paid - nonCashTotal;
  if (nonCashTotal > total) {
    errors.push(
      "Mobile money, card and credit cannot be more than the amount due. Only cash can be over-paid.",
    );
  }
  const due = Math.max(0, total - paid);
  const change = Math.max(0, paid - total);
  if (change > cashTotal) errors.push("Change cannot be more than the cash received.");
  if (total <= 0) errors.push("The cart is empty.");
  if (due > 0) errors.push("Payments do not cover the total yet.");
  return { tenders, paid, due, change, errors: [...new Set(errors)] };
}

/** Gross profit on sale lines, in USD cents, converting revenue at the sale's rate. */
export function saleGrossProfitUsd(sale: {
  saleCurrency: Currency;
  exchangeRate: RateHundredths;
  total: Minor;
  items: { qty: number; unitCostUsd: Minor }[];
}): Minor {
  const revenue = convert(sale.total, sale.saleCurrency, "USD", sale.exchangeRate);
  const cogs = sale.items.reduce((a, i) => a + i.qty * i.unitCostUsd, 0);
  return revenue - cogs;
}

/** "BK-20261221-0043" */
export function formatReceiptNo(dayKey: string, seq: number): string {
  return `BK-${dayKey.replaceAll("-", "")}-${String(seq).padStart(4, "0")}`;
}

/** "BK-0043" — the short form used in tables. */
export function shortReceiptNo(receiptNo: string): string {
  const parts = receiptNo.split("-");
  return parts.length === 3 ? `${parts[0]}-${parts[2]}` : receiptNo;
}

/**
 * Amount to pre-fill for a payment method so it settles what is still due.
 * Cash in another currency rounds up so it covers the due amount (change comes
 * back in the sale currency); non-cash never exceeds the due amount.
 */
export function suggestTender(
  method: PaymentMethod,
  due: Minor,
  saleCurrency: Currency,
  rate: RateHundredths,
): Minor {
  if (due <= 0) return 0;
  const cur = methodCurrency(method, saleCurrency);
  if (cur === saleCurrency) return due;
  let amt = convert(due, saleCurrency, cur, rate);
  if (methodIsCash(method)) {
    while (convert(amt, cur, saleCurrency, rate) < due) amt += 1;
  } else {
    while (amt > 0 && convert(amt, cur, saleCurrency, rate) > due) amt -= 1;
  }
  return amt;
}

/** Note/bill amounts offered as one-tap cash buttons, above the due amount. */
export function quickCash(due: Minor, currency: Currency): Minor[] {
  const notes =
    currency === "USD" ? [500, 1000, 2000, 5000, 10000] : [500, 1000, 2000, 5000, 10000, 20000];
  const out = new Set<Minor>();
  for (const n of notes) {
    const v = Math.ceil(due / n) * n;
    if (v > due) out.add(v);
    if (out.size >= 3) break;
  }
  return [...out].sort((a, b) => a - b);
}
