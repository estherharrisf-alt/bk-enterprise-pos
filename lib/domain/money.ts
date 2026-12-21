import type { Currency, Minor, PaymentMethod, RateHundredths } from "@/lib/types";

/**
 * Integer money helpers. Amounts are integer minor units:
 * USD cents, whole LRD. Rates are hundredths of LRD per USD.
 */

export function assertInt(n: number, label = "amount"): void {
  if (!Number.isSafeInteger(n)) throw new Error(`${label} must be a whole number of minor units`);
}

/** Integer division rounded half away from zero. a and b are integers, b > 0. */
export function roundDiv(a: number, b: number): number {
  assertInt(a, "dividend");
  assertInt(b, "divisor");
  if (b <= 0) throw new Error("divisor must be positive");
  const sign = a < 0 ? -1 : 1;
  const abs = Math.abs(a);
  let q = Math.floor(abs / b);
  let r = abs - q * b;
  // Correct any float-division slip so q*b <= abs < (q+1)*b holds exactly.
  while (r < 0) {
    q -= 1;
    r += b;
  }
  while (r >= b) {
    q += 1;
    r -= b;
  }
  if (2 * r >= b) q += 1;
  return sign * q;
}

/**
 * Convert minor units between currencies at a rate in hundredths.
 *  USD cents → LRD:  cents × rate / 10 000
 *  LRD → USD cents:  lrd × 10 000 / rate
 */
export function convert(amount: Minor, from: Currency, to: Currency, rate: RateHundredths): Minor {
  assertInt(amount);
  assertInt(rate, "rate");
  if (from === to) return amount;
  if (from === "USD") return roundDiv(amount * rate, 10_000);
  return roundDiv(amount * 10_000, rate);
}

/** Parse a user-typed amount ("25", "25.5", "1,200") into minor units, or null if invalid. */
export function parseAmount(input: string, currency: Currency): Minor | null {
  const cleaned = input.replace(/[,\s$L]/g, "");
  if (cleaned === "") return null;
  if (currency === "LRD") {
    if (!/^\d+$/.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isSafeInteger(n) ? n : null;
  }
  const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!m) return null;
  const whole = Number(m[1]);
  const frac = Number((m[2] ?? "").padEnd(2, "0"));
  const cents = whole * 100 + frac;
  return Number.isSafeInteger(cents) ? cents : null;
}

/** Parse a rate such as "185" or "185.25" into hundredths. */
export function parseRate(input: string): RateHundredths | null {
  const cents = parseAmount(input, "USD");
  return cents && cents > 0 ? cents : null;
}

const groupFmt = new Intl.NumberFormat("en-US");

function group(n: number): string {
  return groupFmt.format(n);
}

/** "$25.00" or "L$4,600". Negative amounts show "−$5.00". */
export function formatMoney(
  amount: Minor,
  currency: Currency,
  opts: { sign?: boolean } = {},
): string {
  const neg = amount < 0;
  const abs = Math.abs(amount);
  const body =
    currency === "USD"
      ? `$${group(Math.floor(abs / 100))}.${String(abs % 100).padStart(2, "0")}`
      : `L$${group(abs)}`;
  if (neg) return `−${body}`;
  if (opts.sign && amount > 0) return `+${body}`;
  return body;
}

/** Plain number for the receipt lines: "4,600" or "25.00". */
export function formatPlain(amount: Minor, currency: Currency): string {
  const neg = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  return currency === "USD"
    ? `${neg}${group(Math.floor(abs / 100))}.${String(abs % 100).padStart(2, "0")}`
    : `${neg}${group(abs)}`;
}

/** Amount shown in an input box, without symbols or grouping. */
export function toInputValue(amount: Minor, currency: Currency): string {
  if (currency === "LRD") return String(amount);
  return `${Math.floor(amount / 100)}.${String(amount % 100).padStart(2, "0")}`;
}

export function formatRate(rate: RateHundredths): string {
  return `${group(Math.floor(rate / 100))}.${String(rate % 100).padStart(2, "0")}`;
}

/** Whole-unit compact figure for dashboard tiles: "$6,480" / "L$1.2M". */
export function formatCompact(amount: Minor, currency: Currency): string {
  const units = currency === "USD" ? roundDiv(amount, 100) : amount;
  const sym = currency === "USD" ? "$" : "L$";
  const neg = units < 0 ? "−" : "";
  const abs = Math.abs(units);
  if (abs >= 1_000_000) return `${neg}${sym}${(roundDiv(abs, 10_000) / 100).toFixed(2)}M`;
  return `${neg}${sym}${group(abs)}`;
}

/** Fixed currency of each payment method. Credit follows the sale currency. */
export function methodCurrency(method: PaymentMethod, saleCurrency: Currency): Currency {
  switch (method) {
    case "cash_usd":
    case "card":
      return "USD";
    case "cash_lrd":
    case "orange_money":
    case "mtn_momo":
      return "LRD";
    case "credit":
      return saleCurrency;
  }
}

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash_usd: "Cash USD",
  cash_lrd: "Cash LRD",
  orange_money: "Orange Money",
  mtn_momo: "MTN MoMo",
  card: "Card",
  credit: "Credit",
};

/** Methods that need a reference number (wallet transaction id, card slip). */
export function methodNeedsReference(method: PaymentMethod): boolean {
  return method === "orange_money" || method === "mtn_momo" || method === "card";
}

/** Only cash can be over-tendered; change always comes from a cash drawer. */
export function methodIsCash(method: PaymentMethod): boolean {
  return method === "cash_usd" || method === "cash_lrd";
}

/** Sum of a list of integers, checked. */
export function sum(values: number[]): number {
  let total = 0;
  for (const v of values) {
    assertInt(v);
    total += v;
  }
  assertInt(total, "total");
  return total;
}
