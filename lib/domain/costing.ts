import type { Minor, Purchase } from "@/lib/types";
import { roundDiv } from "./money";

/**
 * Weighted-average unit cost after receiving `receivedQty` units at `unitCost`.
 * If nothing (or a negative quantity) is on hand, the new cost is the received cost.
 */
export function weightedAverageCost(
  onHand: number,
  currentAvg: Minor,
  receivedQty: number,
  unitCost: Minor,
): Minor {
  if (receivedQty <= 0) return currentAvg;
  if (onHand <= 0) return unitCost;
  return roundDiv(onHand * currentAvg + receivedQty * unitCost, onHand + receivedQty);
}

/**
 * Split `total` across `weights` in proportion, using largest remainders so the
 * parts always add up exactly to `total`. Weights and total are integers ≥ 0.
 */
export function allocate(total: number, weights: readonly number[]): number[] {
  const wSum = weights.reduce((a, b) => a + b, 0);
  if (wSum === 0 || total === 0) return weights.map(() => 0);
  const raw = weights.map((w) => {
    const exact = total * w;
    const base = Math.floor(exact / wSum);
    return { base, rem: exact - base * wSum };
  });
  let left = total - raw.reduce((a, r) => a + r.base, 0);
  const order = raw.map((r, i) => ({ i, rem: r.rem })).sort((a, b) => b.rem - a.rem || a.i - b.i);
  const out = raw.map((r) => r.base);
  for (let k = 0; left > 0; k = (k + 1) % out.length, left--) out[order[k].i] += 1;
  return out;
}

export interface ReceiveLine {
  qty: number;
  unitCost: Minor;
}

/**
 * Landed cost per unit for each line of one receipt. The receipt's share of
 * `landedTotal` is proportional to the value received vs. the purchase's ordered value.
 */
export function landedUnitCosts(
  lines: readonly ReceiveLine[],
  landedTotal: Minor,
  orderedValue: Minor,
): Minor[] {
  const receivedValues = lines.map((l) => l.qty * l.unitCost);
  const receiptValue = receivedValues.reduce((a, b) => a + b, 0);
  if (landedTotal <= 0 || orderedValue <= 0 || receiptValue <= 0)
    return lines.map((l) => l.unitCost);
  const receiptShare = roundDiv(landedTotal * receiptValue, orderedValue);
  const shares = allocate(receiptShare, receivedValues);
  return lines.map((l, i) => (l.qty > 0 ? l.unitCost + roundDiv(shares[i], l.qty) : l.unitCost));
}

/** Value of a purchase owed to the supplier: goods received plus their share of landed costs. */
export function purchasePayableUsd(p: Pick<Purchase, "items" | "landedCostUsd">): Minor {
  const ordered = p.items.reduce((a, i) => a + i.qtyOrdered * i.unitCostUsd, 0);
  const received = p.items.reduce((a, i) => a + i.qtyReceived * i.unitCostUsd, 0);
  const landed = ordered > 0 ? roundDiv(p.landedCostUsd * received, ordered) : 0;
  return received + landed;
}
