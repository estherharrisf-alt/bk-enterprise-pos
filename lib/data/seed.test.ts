import { describe, expect, it } from "vitest";
import { createSeed } from "./seed";
import { stockLevels, verifyLedger } from "@/lib/domain/stock";
import { accountBalance, supplierBalanceUsd } from "./ops";

const NOW = new Date("2026-12-21T14:30:00Z");

describe("seed", () => {
  const d = createSeed(NOW);

  it("is deterministic for the same clock", () => {
    const again = createSeed(NOW);
    expect(again.sales.length).toBe(d.sales.length);
    expect(JSON.stringify(again.movements)).toBe(JSON.stringify(d.movements));
  });

  it("has realistic volume and fits comfortably in localStorage", () => {
    const size = JSON.stringify(d).length;
    console.log(
      `sales=${d.sales.length} movements=${d.movements.length} variations=${d.variations.length} products=${d.products.length} size=${(size / 1024).toFixed(0)}KB`,
    );
    expect(d.products.length).toBeGreaterThanOrEqual(25);
    expect(d.products.length).toBeLessThanOrEqual(40);
    expect(d.categories).toHaveLength(8);
    expect(d.sales.length).toBeGreaterThan(200);
    expect(size).toBeLessThan(2_500_000);
  });

  it("keeps the stock ledger internally consistent and never negative", () => {
    expect(verifyLedger(d.movements)).toEqual([]);
    for (const q of stockLevels(d.movements).values()) expect(q).toBeGreaterThanOrEqual(0);
  });

  it("deducts exactly what was sold", () => {
    const soldUnits = d.sales.flatMap((s) => s.items).reduce((a, i) => a + i.qty, 0);
    const saleMoves = d.movements
      .filter((m) => m.type === "sale")
      .reduce((a, m) => a - m.quantity, 0);
    expect(saleMoves).toBe(soldUnits);
  });

  it("populates alerts: some variations low and some out of stock", () => {
    const levels = stockLevels(d.movements);
    const out = d.variations.filter((v) => (levels.get(v.id) ?? 0) === 0).length;
    console.log(`out of stock variations=${out}`);
    expect(out).toBeGreaterThan(2);
  });

  it("has open purchases, supplier and customer balances, and cash in the drawers", () => {
    expect(d.purchases.some((p) => p.status === "draft")).toBe(true);
    expect(d.purchases.some((p) => p.status === "partially_received")).toBe(true);
    const owed = d.suppliers.reduce((a, s) => a + supplierBalanceUsd(d, s.id), 0);
    expect(owed).toBeGreaterThan(0);
    for (const a of d.accounts) {
      if (a.kind !== "card") expect(accountBalance(d, a.id)).toBeGreaterThan(0);
    }
  });

  it("uses all six payment methods and both currencies", () => {
    const methods = new Set(d.sales.flatMap((s) => s.payments.map((p) => p.method)));
    expect([...methods].sort()).toEqual([
      "card",
      "cash_lrd",
      "cash_usd",
      "credit",
      "mtn_momo",
      "orange_money",
    ]);
    expect(new Set(d.sales.map((s) => s.saleCurrency)).size).toBe(2);
    expect(new Set(d.sales.map((s) => s.exchangeRate)).size).toBeGreaterThan(1);
  });

  it("leaves today's cashier shift open with sales in it", () => {
    const musu = d.users.find((u) => u.username === "musu")!;
    const open = d.shifts.find((s) => s.userId === musu.id && s.status === "open");
    expect(open).toBeDefined();
    expect(d.sales.some((s) => s.shiftId === open!.id)).toBe(true);
  });
});

describe("seed at other times of day", () => {
  for (const iso of [
    "2026-12-21T05:45:00Z",
    "2026-12-21T08:05:00Z",
    "2026-12-21T23:30:00Z",
    "2027-03-01T12:00:00Z",
  ]) {
    it(`builds a consistent store at ${iso}`, () => {
      const d = createSeed(new Date(iso));
      expect(verifyLedger(d.movements)).toEqual([]);
      expect(d.sales.every((s) => s.timestamp <= iso)).toBe(true);
    });
  }
});
