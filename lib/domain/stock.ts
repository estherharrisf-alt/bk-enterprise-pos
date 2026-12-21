import type { ID, StockMovement } from "@/lib/types";

/** Available stock per variation, computed only from the ledger. */
export function stockLevels(movements: readonly StockMovement[]): Map<ID, number> {
  const levels = new Map<ID, number>();
  for (const m of movements)
    levels.set(m.variationId, (levels.get(m.variationId) ?? 0) + m.quantity);
  return levels;
}

export function stockOf(movements: readonly StockMovement[], variationId: ID): number {
  let q = 0;
  for (const m of movements) if (m.variationId === variationId) q += m.quantity;
  return q;
}

export type StockStatus = "out" | "low" | "ok";

export function stockStatus(qty: number, reorderLevel: number): StockStatus {
  if (qty <= 0) return "out";
  if (qty <= reorderLevel) return "low";
  return "ok";
}

/**
 * Checks that the stored previous/resulting quantities agree with the running sum
 * of the ledger, movement by movement. Returns the ids of movements that disagree.
 */
export function verifyLedger(movements: readonly StockMovement[]): ID[] {
  const running = new Map<ID, number>();
  const bad: ID[] = [];
  const ordered = [...movements].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  for (const m of ordered) {
    const prev = running.get(m.variationId) ?? 0;
    const next = prev + m.quantity;
    if (m.previousQty !== prev || m.resultingQty !== next) bad.push(m.id);
    running.set(m.variationId, next);
  }
  return bad;
}
