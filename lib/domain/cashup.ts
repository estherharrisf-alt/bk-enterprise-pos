import type {
  AccountEntry,
  CashUpChannel,
  ChannelCount,
  Currency,
  FinancialAccount,
  Minor,
  TillShift,
} from "@/lib/types";

export const CASHUP_CHANNELS: {
  channel: CashUpChannel;
  currency: Currency;
  label: string;
  source: string;
}[] = [
  { channel: "cash_usd", currency: "USD", label: "Cash USD", source: "Counted in the drawer" },
  { channel: "cash_lrd", currency: "LRD", label: "Cash LRD", source: "Counted in the drawer" },
  {
    channel: "orange_money",
    currency: "LRD",
    label: "Orange Money",
    source: "From wallet statement",
  },
  { channel: "mtn_momo", currency: "LRD", label: "MTN MoMo", source: "From wallet statement" },
  { channel: "card", currency: "USD", label: "Card", source: "From terminal report" },
];

/** LRD notes counted at close, largest first. */
export const LRD_DENOMINATIONS = [1000, 500, 100, 50, 20, 10, 5] as const;

/**
 * Expected amount per channel for a shift: the opening float (cash only) plus every
 * money-account entry made during the shift (sales, change, refunds, cash expenses…).
 * Each channel stays in its own currency — nothing is converted.
 */
export function expectedByChannel(
  shift: Pick<TillShift, "id" | "openingFloatUsd" | "openingFloatLrd">,
  accounts: readonly FinancialAccount[],
  entries: readonly AccountEntry[],
): Record<CashUpChannel, Minor> {
  const out: Record<CashUpChannel, Minor> = {
    cash_usd: shift.openingFloatUsd,
    cash_lrd: shift.openingFloatLrd,
    orange_money: 0,
    mtn_momo: 0,
    card: 0,
  };
  const kindOf = new Map(accounts.map((a) => [a.id, a.kind]));
  for (const e of entries) {
    if (e.shiftId !== shift.id || e.type === "cashup_difference") continue;
    const kind = kindOf.get(e.accountId);
    if (kind && kind !== "bank") out[kind] += e.amount;
  }
  return out;
}

export function buildCounts(
  expected: Record<CashUpChannel, Minor>,
  counted: Partial<Record<CashUpChannel, Minor>>,
): ChannelCount[] {
  return CASHUP_CHANNELS.map(({ channel, currency }) => {
    const c = counted[channel] ?? expected[channel];
    return {
      channel,
      currency,
      expected: expected[channel],
      counted: c,
      difference: c - expected[channel],
    };
  });
}

export function notesTotal(notes: Record<string, number>): Minor {
  return LRD_DENOMINATIONS.reduce((a, d) => a + d * (notes[String(d)] ?? 0), 0);
}

export type CountStatus = "balanced" | "short" | "over";
export function countStatus(difference: Minor): CountStatus {
  return difference === 0 ? "balanced" : difference < 0 ? "short" : "over";
}

/** A reason is required whenever any channel does not balance. */
export function needsReason(counts: readonly ChannelCount[]): boolean {
  return counts.some((c) => c.difference !== 0);
}
