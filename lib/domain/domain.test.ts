import { describe, expect, it } from "vitest";
import { convert, formatMoney, parseAmount, parseRate, roundDiv } from "./money";
import { allocate, landedUnitCosts, purchasePayableUsd, weightedAverageCost } from "./costing";
import { computeTotals, formatReceiptNo, maxDiscount, settle, shortReceiptNo } from "./sale";
import { stockLevels, stockStatus, verifyLedger } from "./stock";
import { buildCounts, expectedByChannel, needsReason, notesTotal } from "./cashup";
import { can } from "./permissions";
import { presetRange, dayKey } from "./time";
import type { AccountEntry, FinancialAccount, StockMovement } from "@/lib/types";

describe("money", () => {
  it("rounds integer division half away from zero", () => {
    expect(roundDiv(5, 2)).toBe(3);
    expect(roundDiv(4, 3)).toBe(1);
    expect(roundDiv(-5, 2)).toBe(-3);
    expect(roundDiv(1_234_567_891, 7)).toBe(176_366_842);
  });

  it("converts between USD cents and LRD at a rate in hundredths", () => {
    expect(convert(6000, "USD", "LRD", 18500)).toBe(11100); // $60 → L$11,100 (mock-up)
    expect(convert(11100, "LRD", "USD", 18500)).toBe(6000);
    expect(convert(1000, "LRD", "USD", 18500)).toBe(541); // L$1,000 → $5.41
    expect(convert(50, "USD", "LRD", 18500)).toBe(93); // $0.50 → L$92.5 → L$93
    expect(convert(123, "USD", "USD", 18500)).toBe(123);
  });

  it("never produces float artefacts like 0.1 + 0.2", () => {
    expect(parseAmount("0.10", "USD")! + parseAmount("0.20", "USD")!).toBe(30);
    expect(formatMoney(30, "USD")).toBe("$0.30");
  });

  it("parses typed amounts and rates", () => {
    expect(parseAmount("25", "USD")).toBe(2500);
    expect(parseAmount("25.5", "USD")).toBe(2550);
    expect(parseAmount("1,200", "LRD")).toBe(1200);
    expect(parseAmount("12.5", "LRD")).toBeNull();
    expect(parseAmount("abc", "USD")).toBeNull();
    expect(parseAmount("1.234", "USD")).toBeNull();
    expect(parseRate("185")).toBe(18500);
    expect(parseRate("185.25")).toBe(18525);
    expect(parseRate("0")).toBeNull();
  });

  it("formats both currencies", () => {
    expect(formatMoney(2500, "USD")).toBe("$25.00");
    expect(formatMoney(4600, "LRD")).toBe("L$4,600");
    expect(formatMoney(-500, "LRD")).toBe("−L$500");
    expect(formatMoney(123456789, "USD")).toBe("$1,234,567.89");
  });
});

describe("weighted-average cost", () => {
  it("blends on-hand and received cost", () => {
    // 10 on hand at $10, receive 10 at $12 → $11
    expect(weightedAverageCost(10, 1000, 10, 1200)).toBe(1100);
    // 3 at $10, 1 at $11 → $10.25
    expect(weightedAverageCost(3, 1000, 1, 1100)).toBe(1025);
  });
  it("uses the received cost when nothing is on hand", () => {
    expect(weightedAverageCost(0, 1000, 5, 1300)).toBe(1300);
    expect(weightedAverageCost(-2, 1000, 5, 1300)).toBe(1300);
  });
  it("allocates exactly, with no lost cents", () => {
    const parts = allocate(1000, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(parts).toEqual([334, 333, 333]);
    expect(allocate(0, [5, 5])).toEqual([0, 0]);
  });
  it("spreads landed cost over received units by value", () => {
    // Ordered value $200, landed $20; receiving everything adds 10%.
    const costs = landedUnitCosts(
      [
        { qty: 10, unitCost: 1000 },
        { qty: 5, unitCost: 2000 },
      ],
      2000,
      20000,
    );
    expect(costs).toEqual([1100, 2200]);
  });
  it("owes suppliers only for what was received", () => {
    const p = {
      landedCostUsd: 2000,
      items: [{ id: "a", variationId: "x", qtyOrdered: 10, qtyReceived: 4, unitCostUsd: 1000 }],
    };
    expect(purchasePayableUsd(p)).toBe(4000 + 800);
  });
});

describe("sale totals and settlement", () => {
  const price = (id: string) => ({ a: 4600, b: 2800, c: 5500 })[id]!;
  it("totals a cart and allocates the discount to lines", () => {
    const t = computeTotals(
      [
        { variationId: "a", qty: 2 },
        { variationId: "b", qty: 1 },
        { variationId: "c", qty: 1 },
      ],
      price,
      500,
    );
    expect(t.subtotal).toBe(17500);
    expect(t.total).toBe(17000);
    expect(t.lineDiscounts.reduce((a, b) => a + b, 0)).toBe(500);
  });
  it("respects the discount limit", () => {
    expect(maxDiscount(17500, 5)).toBe(875);
    expect(maxDiscount(17500, 100)).toBe(17500);
  });
  it("reproduces the mock-up: L$17,000 paid with $60 cash and L$6,000 Orange Money", () => {
    const s = settle(17000, "LRD", 18500, [
      { method: "cash_usd", amount: 6000 },
      { method: "orange_money", amount: 6000, reference: "OM-77412" },
    ]);
    expect(s.errors).toEqual([]);
    expect(s.paid).toBe(17100);
    expect(s.change).toBe(100);
    expect(s.tenders[0].amountInSaleCurrency).toBe(11100);
  });
  it("blocks completion until payments cover the total", () => {
    const s = settle(2500, "USD", 18500, [{ method: "cash_usd", amount: 2000 }]);
    expect(s.due).toBe(500);
    expect(s.errors.join(" ")).toMatch(/do not cover/);
  });
  it("only lets cash be over-tendered", () => {
    const s = settle(2500, "USD", 18500, [{ method: "card", amount: 3000, reference: "x" }]);
    expect(s.errors.join(" ")).toMatch(/Only cash/);
  });
  it("gives change in the sale currency", () => {
    const s = settle(2500, "USD", 18500, [{ method: "cash_lrd", amount: 5000 }]);
    // L$5,000 = $27.03 → change $2.03 in USD
    expect(s.change).toBe(203);
  });
  it("formats receipt numbers", () => {
    expect(formatReceiptNo("2026-12-21", 43)).toBe("BK-20261221-0043");
    expect(shortReceiptNo("BK-20261221-0043")).toBe("BK-0043");
  });
});

describe("stock ledger", () => {
  const m = (
    id: string,
    variationId: string,
    quantity: number,
    prev: number,
    t: string,
  ): StockMovement => ({
    id,
    variationId,
    type: "sale",
    quantity,
    reference: "",
    previousQty: prev,
    resultingQty: prev + quantity,
    userId: "u",
    timestamp: t,
  });
  it("derives stock only from movements", () => {
    const moves = [
      m("1", "v", 10, 0, "2026-01-01"),
      m("2", "v", -3, 10, "2026-01-02"),
      m("3", "w", 4, 0, "2026-01-02"),
    ];
    expect(stockLevels(moves).get("v")).toBe(7);
    expect(stockLevels(moves).get("w")).toBe(4);
    expect(verifyLedger(moves)).toEqual([]);
    expect(verifyLedger([m("1", "v", 10, 0, "a"), m("2", "v", -3, 9, "b")])).toEqual(["2"]);
  });
  it("classifies stock status", () => {
    expect(stockStatus(0, 2)).toBe("out");
    expect(stockStatus(2, 2)).toBe("low");
    expect(stockStatus(3, 2)).toBe("ok");
  });
});

describe("cash-up", () => {
  const accounts = [
    { id: "u", kind: "cash_usd", currency: "USD" },
    { id: "l", kind: "cash_lrd", currency: "LRD" },
    { id: "o", kind: "orange_money", currency: "LRD" },
  ] as FinancialAccount[];
  const e = (accountId: string, amount: number, shiftId = "s1"): AccountEntry => ({
    id: Math.random().toString(),
    accountId,
    type: "sale_payment",
    amount,
    reference: "",
    shiftId,
    userId: "x",
    timestamp: "t",
  });
  it("adds floats and shift entries per channel, in each channel's own currency", () => {
    const exp = expectedByChannel(
      { id: "s1", openingFloatUsd: 2000, openingFloatLrd: 5000 },
      accounts,
      [e("u", 6000), e("l", 17000), e("l", -100), e("o", 6000), e("o", 9999, "other-shift")],
    );
    expect(exp).toEqual({
      cash_usd: 8000,
      cash_lrd: 21900,
      orange_money: 6000,
      mtn_momo: 0,
      card: 0,
    });
  });
  it("requires a reason only when something does not balance", () => {
    const exp = { cash_usd: 34000, cash_lrd: 48250, orange_money: 0, mtn_momo: 0, card: 0 };
    expect(needsReason(buildCounts(exp, { cash_lrd: 48250 }))).toBe(false);
    const short = buildCounts(exp, { cash_lrd: 47750 });
    expect(short.find((c) => c.channel === "cash_lrd")!.difference).toBe(-500);
    expect(needsReason(short)).toBe(true);
  });
  it("totals LRD notes", () => {
    expect(notesTotal({ 1000: 30, 500: 25, 100: 40, 50: 20, 20: 10, 10: 5 })).toBe(47750);
  });
});

describe("permissions", () => {
  it("matches the MVP role table", () => {
    expect(can("cashier", "pos.sell")).toBe(true);
    expect(can("cashier", "costs.view")).toBe(false);
    expect(can("cashier", "purchases.create")).toBe(false);
    expect(can("cashier", "settings.manage")).toBe(false);
    expect(can("storekeeper", "pos.sell")).toBe(false);
    expect(can("storekeeper", "stock.adjust")).toBe(true);
    expect(can("storekeeper", "purchases.receive")).toBe(true);
    expect(can("manager", "settings.manage")).toBe(false);
    expect(can("owner", "settings.manage")).toBe(true);
  });
});

describe("business time", () => {
  it("uses Monrovia days (UTC+0) and ranges", () => {
    const now = new Date("2026-12-21T14:30:00Z");
    expect(dayKey(now)).toBe("2026-12-21");
    const month = presetRange("month", now);
    expect(month.from.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(month.to.toISOString()).toBe("2026-12-22T00:00:00.000Z");
    expect(presetRange("week", now).from.toISOString()).toBe("2026-12-21T00:00:00.000Z"); // a Monday
  });
});

import { quickCash, suggestTender } from "./sale";
describe("tender suggestions", () => {
  it("rounds cash up and non-cash down across currencies", () => {
    // $25.00 due, paid in LRD cash at 185 → L$4,625 covers it
    expect(suggestTender("cash_lrd", 2500, "USD", 18500)).toBe(4625);
    // $25.01 due by Orange Money (LRD) must not exceed the due amount
    const om = suggestTender("orange_money", 2501, "USD", 18500);
    expect(convert(om, "LRD", "USD", 18500)).toBeLessThanOrEqual(2501);
    expect(suggestTender("cash_lrd", 17000, "LRD", 18500)).toBe(17000);
    expect(suggestTender("card", 0, "USD", 18500)).toBe(0);
  });
  it("offers note amounts above what is due", () => {
    expect(quickCash(2350, "USD")).toEqual([2500, 3000, 4000]);
    expect(quickCash(17000, "LRD")).toEqual([18000, 20000]);
    expect(quickCash(16800, "LRD")).toEqual([17000, 18000, 20000]);
  });
});

import { CODE128_PATTERNS, barcodeBars, code128B } from "./barcode";
describe("Code 128 barcode", () => {
  it("has 106 distinct 11-module symbols", () => {
    expect(CODE128_PATTERNS).toHaveLength(106);
    expect(new Set(CODE128_PATTERNS).size).toBe(106);
    for (const p of CODE128_PATTERNS) expect([...p].reduce((a, c) => a + Number(c), 0)).toBe(11);
  });
  it("encodes with start, checksum and stop", () => {
    const w = code128B("BK-20261221-0043");
    // start + 16 chars + checksum = 18 symbols × 6 widths, plus 7 for stop
    expect(w).toHaveLength(18 * 6 + 7);
    expect(w.reduce((a, b) => a + b, 0)).toBe(18 * 11 + 13);
    // "PJJ123C": (104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7) mod 103 = 879 mod 103 = 55
    const ex = code128B("PJJ123C");
    expect(ex.slice(-13, -7).join("")).toBe(CODE128_PATTERNS[55]);
    expect(barcodeBars("A").total).toBe(3 * 11 + 13);
  });
});
