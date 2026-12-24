import { beforeEach, describe, expect, it } from "vitest";
import { LocalRepository, STORAGE_KEY, type StorageLike } from "./local-repository";
import { createSeed } from "./seed";
import type { Session } from "./repository";
import { verifyLedger } from "@/lib/domain/stock";
import { presetRange } from "@/lib/domain/time";
import type { StoreData } from "@/lib/types";

class MemoryStorage implements StorageLike {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

let clock = new Date("2026-12-21T14:30:00Z");
let counter = 0;
const SEED = createSeed(new Date("2026-12-21T14:30:00Z"));

function makeRepo(storage = new MemoryStorage()) {
  return new LocalRepository({
    storage,
    now: () => clock,
    newId: () => `test-${++counter}`,
    seed: () => structuredClone(SEED),
  });
}

function raw(storage: MemoryStorage): StoreData {
  return JSON.parse(storage.getItem(STORAGE_KEY)!);
}

async function sessionFor(repo: LocalRepository, username: string): Promise<Session> {
  const u = await repo.signIn(username, "1234");
  return { userId: u.id };
}

let storage: MemoryStorage;
let repo: LocalRepository;
let owner: Session, manager: Session, cashier: Session, storekeeper: Session;

beforeEach(async () => {
  clock = new Date("2026-12-21T14:30:00Z");
  storage = new MemoryStorage();
  repo = makeRepo(storage);
  owner = await sessionFor(repo, "bendu");
  manager = await sessionFor(repo, "grace");
  cashier = await sessionFor(repo, "musu");
  storekeeper = await sessionFor(repo, "james");
});

async function findVariation(session: Session, sku: string) {
  const cat = await repo.listCatalogue(session);
  for (const p of cat)
    for (const v of p.variations) if (v.sku === sku) return { product: p, variation: v };
  throw new Error(`no ${sku}`);
}

async function inStock(session: Session, min = 2) {
  const cat = await repo.listCatalogue(session);
  for (const p of cat)
    for (const v of p.variations)
      if (v.stock >= min && v.active && p.active) return { product: p, variation: v };
  throw new Error("nothing in stock");
}

describe("sign in", () => {
  it("rejects a wrong PIN", async () => {
    await expect(repo.signIn("musu", "0000")).rejects.toThrow(/not right/);
  });
});

describe("POS acceptance (MVP §8)", () => {
  it("1–3: sells a specific size and colour in USD, deducts only that variation, records payment and receipt", async () => {
    const { variation, product } = await inStock(cashier);
    const sibling = product.variations.find((v) => v.id !== variation.id)!;
    const before = variation.stock;
    const drawerBefore = (await repo.listAccounts(owner)).find(
      (a) => a.kind === "cash_usd",
    )!.balance;

    const { sale, duplicate } = await repo.recordSale(cashier, {
      requestId: "req-usd-1",
      saleCurrency: "USD",
      lines: [{ variationId: variation.id, qty: 1 }],
      discount: 0,
      payments: [{ method: "cash_usd", amount: variation.priceUsd + 500 }],
    });
    expect(duplicate).toBe(false);
    expect(sale.receiptNo).toMatch(/^BK-20261221-\d{4}$/);
    expect(sale.total).toBe(variation.priceUsd);
    expect(sale.change).toBe(500);
    expect(sale.items[0].unitCostUsd).toBeNull(); // cashier never sees cost

    const after = await findVariation(cashier, variation.sku);
    expect(after.variation.stock).toBe(before - 1);
    expect((await findVariation(cashier, sibling.sku)).variation.stock).toBe(sibling.stock);

    const drawerAfter = (await repo.listAccounts(owner)).find(
      (a) => a.kind === "cash_usd",
    )!.balance;
    expect(drawerAfter - drawerBefore).toBe(variation.priceUsd); // paid in, change out

    const moves = await repo.listMovements(owner, { variationId: variation.id });
    expect(moves[0]).toMatchObject({
      type: "sale",
      quantity: -1,
      reference: sale.receiptNo,
      resultingQty: before - 1,
    });

    const history = await repo.listSales(owner, { range: presetRange("today", clock) });
    expect(history[0].id).toBe(sale.id);
  });

  it("4–5: sells in LRD at the configured rate and keeps that rate after the rate changes", async () => {
    const { variation } = await inStock(cashier);
    const { sale } = await repo.recordSale(cashier, {
      requestId: "req-lrd-1",
      saleCurrency: "LRD",
      lines: [{ variationId: variation.id, qty: 1 }],
      discount: 0,
      payments: [
        { method: "cash_usd", amount: 1000 }, // $10 at 185.00 = L$1,850
        { method: "cash_lrd", amount: variation.priceLrd },
      ],
    });
    expect(sale.exchangeRate).toBe(18500);
    expect(sale.payments[0].amountInSaleCurrency).toBe(1850);
    expect(sale.change).toBe(1850);

    await repo.setExchangeRate(owner, 19000);
    const again = await repo.getSale(owner, sale.id);
    expect(again.exchangeRate).toBe(18500);
    expect(again.payments[0].amountInSaleCurrency).toBe(1850);
    expect((await repo.getSettings()).currentRate).toBe(19000);
  });

  it("6: a duplicate checkout records only one sale", async () => {
    const { variation } = await inStock(cashier);
    const draft = {
      requestId: "req-dup",
      saleCurrency: "USD" as const,
      lines: [{ variationId: variation.id, qty: 1 }],
      discount: 0,
      payments: [{ method: "cash_usd" as const, amount: variation.priceUsd }],
    };
    const salesBefore = raw(storage).sales.length;
    const [a, b] = await Promise.all([
      repo.recordSale(cashier, draft),
      repo.recordSale(cashier, draft),
    ]);
    const c = await repo.recordSale(cashier, draft);
    expect(raw(storage).sales.length).toBe(salesBefore + 1);
    expect(new Set([a.sale.id, b.sale.id, c.sale.id]).size).toBe(1);
    expect(c.duplicate).toBe(true);
    expect((await findVariation(cashier, variation.sku)).variation.stock).toBe(variation.stock - 1);
  });

  it("7: blocks selling more than is in stock unless the owner enables override", async () => {
    const { variation } = await inStock(cashier, 1);
    const draft = (requestId: string) => ({
      requestId,
      saleCurrency: "USD" as const,
      lines: [{ variationId: variation.id, qty: variation.stock + 1 }],
      discount: 0,
      payments: [
        { method: "cash_usd" as const, amount: variation.priceUsd * (variation.stock + 1) },
      ],
    });
    const before = storage.getItem(STORAGE_KEY);
    await expect(repo.recordSale(cashier, draft("over-1"))).rejects.toThrow(/in stock/);
    expect(storage.getItem(STORAGE_KEY)).toBe(before); // nothing partially saved

    await expect(repo.updateSettings(cashier, { allowOversell: true })).rejects.toThrow(
      /not allowed/,
    );
    await repo.updateSettings(owner, { allowOversell: true });
    await expect(repo.recordSale(cashier, draft("over-2"))).resolves.toBeTruthy();
  });

  it("enforces the cashier discount limit (5%)", async () => {
    const { variation } = await inStock(cashier);
    const tooMuch = Math.floor(variation.priceUsd * 0.06);
    await expect(
      repo.recordSale(cashier, {
        requestId: "disc",
        saleCurrency: "USD",
        lines: [{ variationId: variation.id, qty: 1 }],
        discount: tooMuch,
        payments: [{ method: "cash_usd", amount: variation.priceUsd }],
      }),
    ).rejects.toThrow(/limit of 5%/);
  });

  it("sells on credit only to a named customer within the credit limit", async () => {
    const { variation } = await inStock(cashier);
    const customers = await repo.listCustomers(cashier);
    const noCredit = customers.find((c) => c.creditLimitLrd === 0)!;
    const withCredit = customers.find((c) => c.creditLimitLrd - c.balanceLrd > variation.priceLrd)!;
    const base = {
      saleCurrency: "LRD" as const,
      lines: [{ variationId: variation.id, qty: 1 }],
      discount: 0,
      payments: [{ method: "credit" as const, amount: variation.priceLrd }],
    };
    await expect(repo.recordSale(cashier, { ...base, requestId: "cr-1" })).rejects.toThrow(
      /named customer/,
    );
    await expect(
      repo.recordSale(cashier, { ...base, requestId: "cr-2", customerId: noCredit.id }),
    ).rejects.toThrow(/credit limit/);
    await repo.recordSale(cashier, { ...base, requestId: "cr-3", customerId: withCredit.id });
    const after = (await repo.listCustomers(owner)).find((c) => c.id === withCredit.id)!;
    expect(after.balanceLrd).toBe(withCredit.balanceLrd + variation.priceLrd);
  });

  it("requires an open shift to sell", async () => {
    const { variation } = await inStock(owner);
    await expect(
      repo.recordSale(storekeeper, {
        requestId: "sk",
        saleCurrency: "USD",
        lines: [{ variationId: variation.id, qty: 1 }],
        discount: 0,
        payments: [{ method: "cash_usd", amount: variation.priceUsd }],
      }),
    ).rejects.toThrow(/not allowed/);
    // Bendu (owner) has no shift today in the seed unless she opened one.
    const open = await repo.getOpenShift(owner);
    if (!open) {
      await expect(
        repo.recordSale(owner, {
          requestId: "own",
          saleCurrency: "USD",
          lines: [{ variationId: variation.id, qty: 1 }],
          discount: 0,
          payments: [{ method: "cash_usd", amount: variation.priceUsd }],
        }),
      ).rejects.toThrow(/Open your till shift/);
    }
  });
});

describe("cash-up", () => {
  it("expected figures move with a sale; a short count needs a reason and adjusts the drawer", async () => {
    const shift = (await repo.getOpenShift(cashier))!;
    const before = await repo.getShiftSummary(cashier, shift.id);
    const { variation } = await inStock(cashier);
    await repo.recordSale(cashier, {
      requestId: "cu-1",
      saleCurrency: "LRD",
      lines: [{ variationId: variation.id, qty: 1 }],
      discount: 0,
      payments: [{ method: "orange_money", amount: variation.priceLrd, reference: "OM-1" }],
    });
    const after = await repo.getShiftSummary(cashier, shift.id);
    expect(after.expected.orange_money - before.expected.orange_money).toBe(variation.priceLrd);

    const counted = { ...after.expected, cash_lrd: after.expected.cash_lrd - 500 };
    await expect(repo.closeShift(cashier, shift.id, { counted })).rejects.toThrow(/reason/);
    const lrdBefore = (await repo.listAccounts(owner)).find((a) => a.kind === "cash_lrd")!.balance;
    await repo.closeShift(cashier, shift.id, { counted, note: "Gave too much change" });
    const lrdAfter = (await repo.listAccounts(owner)).find((a) => a.kind === "cash_lrd")!.balance;
    expect(lrdAfter - lrdBefore).toBe(-500);
    expect(await repo.getOpenShift(cashier)).toBeNull();
  });
});

describe("product & inventory acceptance", () => {
  it("1–5: creates a shirt with sizes and colours, opening stock, an adjustment with reason, and a consistent ledger", async () => {
    const cats = await repo.listCategories();
    const shirts = cats.find((c) => c.name === "Shirts")!;
    const combos = [
      ["M", "Blue", 4],
      ["L", "Blue", 3],
      ["M", "White", 5],
    ] as const;
    const id = await repo.saveProduct(manager, {
      name: "Test Poplin Shirt",
      sku: "SH-TST",
      categoryId: shirts.id,
      reorderLevel: 1,
      active: true,
      variations: combos.map(([size, colour, qty]) => ({
        size,
        colour,
        colourHex: "#123456",
        sku: `SH-TST-${colour.slice(0, 3).toUpperCase()}-${size}`,
        barcode: "",
        priceUsd: 2000,
        priceLrd: 3700,
        active: true,
        openingQty: qty,
        openingCostUsd: 900,
      })),
    });
    const product = (await repo.listCatalogue(manager)).find((p) => p.id === id)!;
    expect(product.variations.map((v) => v.stock).sort()).toEqual([3, 4, 5]);

    const v = product.variations.find((x) => x.size === "M" && x.colour === "Blue")!;
    await expect(
      repo.adjustStock(storekeeper, {
        variationId: v.id,
        quantity: -1,
        type: "adjustment",
        reason: " ",
      }),
    ).rejects.toThrow(/reason/);
    await expect(
      repo.adjustStock(storekeeper, {
        variationId: v.id,
        quantity: -10,
        type: "adjustment",
        reason: "x",
      }),
    ).rejects.toThrow(/below zero/);
    await repo.adjustStock(storekeeper, {
      variationId: v.id,
      quantity: -1,
      type: "adjustment",
      reason: "Damaged in fitting room",
    });
    expect((await findVariation(manager, v.sku)).variation.stock).toBe(3);
    expect(verifyLedger(raw(storage).movements)).toEqual([]);
    const moves = await repo.listMovements(manager, { variationId: v.id });
    expect(moves.map((m) => m.type)).toEqual(["adjustment", "opening"]);
  });

  it("only owner/manager can change prices; storekeeper can edit details", async () => {
    const { product } = await findVariation(owner, "SH-OXF-BLU-M");
    const input = {
      id: product.id,
      name: product.name,
      sku: product.sku,
      categoryId: product.categoryId,
      reorderLevel: product.reorderLevel,
      active: true,
      variations: product.variations.map((v) => ({
        ...v,
        priceUsd: v.priceUsd + 100,
        priceLrd: v.priceLrd,
      })),
    };
    await expect(repo.saveProduct(storekeeper, input)).rejects.toThrow(/not allowed/);
    await repo.saveProduct(storekeeper, {
      ...input,
      variations: product.variations.map((v) => ({ ...v })),
      reorderLevel: 4,
    });
  });
});

describe("purchase acceptance", () => {
  it("1–5: supplier, multi-variation purchase, only received quantities raise stock, partial payment balance", async () => {
    const supplierId = await repo.saveSupplier(manager, {
      name: "Test Supplier Ltd",
      contactName: "A. B.",
      phone: "0770 000 999",
    });
    const a = await findVariation(manager, "TS-CRW-BLA-M");
    const b = await findVariation(manager, "TS-CRW-WHI-M");
    const pid = await repo.createPurchase(manager, {
      supplierId,
      invoiceRef: "TS-001",
      date: clock.toISOString(),
      landedCostUsd: 0,
      items: [
        { variationId: a.variation.id, qtyOrdered: 10, unitCostUsd: 600 },
        { variationId: b.variation.id, qtyOrdered: 6, unitCostUsd: 600 },
      ],
    });
    // Ordered but not received: no stock change, nothing owed.
    expect((await findVariation(manager, a.variation.sku)).variation.stock).toBe(a.variation.stock);
    expect((await repo.listSuppliers(manager)).find((s) => s.id === supplierId)!.balanceUsd).toBe(
      0,
    );

    const p = (await repo.listPurchases(manager)).find((x) => x.id === pid)!;
    const lineA = p.items.find((i) => i.variationId === a.variation.id)!;
    const lineB = p.items.find((i) => i.variationId === b.variation.id)!;
    await expect(
      repo.receivePurchase(cashier, pid, [{ itemId: lineA.id, qty: 1 }]),
    ).rejects.toThrow(/not allowed/);
    await repo.receivePurchase(storekeeper, pid, [
      { itemId: lineA.id, qty: 8 },
      { itemId: lineB.id, qty: 0 },
    ]);
    expect((await findVariation(manager, a.variation.sku)).variation.stock).toBe(
      a.variation.stock + 8,
    );
    expect((await findVariation(manager, b.variation.sku)).variation.stock).toBe(b.variation.stock);
    expect((await repo.listPurchases(manager)).find((x) => x.id === pid)!.status).toBe(
      "partially_received",
    );

    // Weighted average updated: (onHand × old + 8 × $6) / (onHand + 8)
    const expectedAvg = Math.round(
      (a.variation.stock * a.variation.avgCostUsd! + 8 * 600) / (a.variation.stock + 8),
    );
    expect(
      Math.abs((await findVariation(manager, a.variation.sku)).variation.avgCostUsd! - expectedAvg),
    ).toBeLessThanOrEqual(1);

    const bank = (await repo.listAccounts(owner)).find((x) => x.kind === "bank")!;
    await repo.paySupplier(manager, {
      supplierId,
      purchaseId: pid,
      amountUsd: 2000,
      accountId: bank.id,
      reference: "part",
    });
    expect((await repo.listSuppliers(manager)).find((s) => s.id === supplierId)!.balanceUsd).toBe(
      8 * 600 - 2000,
    );
  });
});

describe("returns & expenses acceptance", () => {
  it("1–2: a return is linked to its sale and restores stock only after approval", async () => {
    const { variation } = await inStock(cashier);
    const { sale } = await repo.recordSale(cashier, {
      requestId: "ret-1",
      saleCurrency: "USD",
      lines: [{ variationId: variation.id, qty: 1 }],
      discount: 0,
      payments: [{ method: "cash_usd", amount: variation.priceUsd }],
    });
    const afterSale = (await findVariation(manager, variation.sku)).variation.stock;
    await expect(
      repo.createReturn(cashier, {
        saleId: sale.id,
        items: [{ saleItemId: sale.items[0].id, qty: 1 }],
        reason: "x",
        outcome: "refund",
        refundMethod: "cash_usd",
      }),
    ).rejects.toThrow(/not allowed/);
    const rid = await repo.createReturn(manager, {
      saleId: sale.id,
      items: [{ saleItemId: sale.items[0].id, qty: 1 }],
      reason: "Wrong size",
      outcome: "refund",
      refundMethod: "cash_usd",
    });
    expect((await findVariation(manager, variation.sku)).variation.stock).toBe(afterSale);
    await repo.decideReturn(manager, rid, {
      approve: true,
      condition: "sellable",
      note: "Unworn, tags on",
    });
    expect((await findVariation(manager, variation.sku)).variation.stock).toBe(afterSale + 1);
    const view = (await repo.listReturns(manager)).find((r) => r.id === rid)!;
    expect(view.receiptNo).toBe(sale.receiptNo);
    expect((await repo.getSale(owner, sale.id)).returnIds).toContain(rid);
    // A second return of the same unit is refused.
    await expect(
      repo.createReturn(manager, {
        saleId: sale.id,
        items: [{ saleItemId: sale.items[0].id, qty: 1 }],
        reason: "again",
        outcome: "refund",
        refundMethod: "cash_usd",
      }),
    ).rejects.toThrow(/can still be returned/);
  });

  it("damaged returns are approved without restocking", async () => {
    const { variation } = await inStock(cashier);
    const { sale } = await repo.recordSale(cashier, {
      requestId: "ret-2",
      saleCurrency: "USD",
      lines: [{ variationId: variation.id, qty: 1 }],
      discount: 0,
      payments: [{ method: "cash_usd", amount: variation.priceUsd }],
    });
    const stock = (await findVariation(manager, variation.sku)).variation.stock;
    const rid = await repo.createReturn(manager, {
      saleId: sale.id,
      items: [{ saleItemId: sale.items[0].id, qty: 1 }],
      reason: "Torn",
      outcome: "refund",
      refundMethod: "cash_usd",
    });
    await repo.decideReturn(owner, rid, { approve: true, condition: "damaged", note: "Torn seam" });
    expect((await findVariation(manager, variation.sku)).variation.stock).toBe(stock);
  });

  it("3: an expense shows in the expense list and the period figures", async () => {
    const range = presetRange("today", clock);
    const before = await repo.getDashboardMetrics(owner, range, "LRD");
    const lrd = (await repo.listAccounts(owner)).find((a) => a.kind === "cash_lrd")!;
    await repo.recordExpense(manager, {
      date: clock.toISOString(),
      category: "Transport",
      description: "Keke to market",
      amount: 750,
      accountId: lrd.id,
    });
    const list = await repo.listExpenses(owner, { range });
    expect(list[0]).toMatchObject({ category: "Transport", amount: 750, currency: "LRD" });
    const after = await repo.getDashboardMetrics(owner, range, "LRD");
    expect(after.current.expenses - before.current.expenses).toBe(750);
    const report = await repo.getReport(owner, "expenses_by_category", range, "LRD");
    expect(report.totals!.value).toBe(after.current.expenses);
  });
});

describe("reports & permissions acceptance", () => {
  it("1: report totals reconcile with the dashboard and the underlying records", async () => {
    const range = presetRange("month", clock);
    for (const cur of ["USD", "LRD"] as const) {
      const m = await repo.getDashboardMetrics(owner, range, cur);
      const daily = await repo.getReport(owner, "sales_daily", range, cur);
      expect(daily.totals!.net).toBe(m.current.netSales);
      expect(daily.totals!.profit).toBe(m.current.grossProfit);
      expect(daily.totals!.transactions).toBe(m.current.transactions);
      const byCat = await repo.getReport(owner, "sales_by_category", range, cur);
      const byProd = await repo.getReport(owner, "sales_by_product", range, cur);
      const byCashier = await repo.getReport(owner, "sales_by_cashier", range, cur);
      for (const r of [byCat, byProd, byCashier]) {
        expect(Math.abs((r.totals!.sales as number) - m.current.sales)).toBeLessThanOrEqual(
          r.rows.length,
        );
      }
      const pay = await repo.getReport(owner, "sales_by_payment", range, cur);
      expect(Math.abs((pay.totals!.value as number) - m.current.sales)).toBeLessThanOrEqual(
        m.current.transactions * 2,
      );
      const profit = await repo.getReport(owner, "profit", range, cur);
      expect(profit.rows.at(-1)!.amount).toBe(m.current.netOperating);
    }
    const stock = await repo.getReport(owner, "stock_current", range, "USD");
    const m = await repo.getDashboardMetrics(owner, range, "USD");
    expect(stock.totals!.stock).toBe(m.stock.units);
    expect(stock.totals!.value).toBe(m.stock.valueAtCost);
  });

  it("2: a cashier cannot see costs, create purchases, or change financial settings", async () => {
    const cat = await repo.listCatalogue(cashier);
    expect(cat.every((p) => p.variations.every((v) => v.avgCostUsd === null))).toBe(true);
    await expect(repo.listPurchases(cashier)).rejects.toThrow(/not allowed/);
    await expect(repo.setExchangeRate(cashier, 20000)).rejects.toThrow(/not allowed/);
    await expect(
      repo.getDashboardMetrics(cashier, presetRange("today", clock), "USD"),
    ).rejects.toThrow(/not allowed/);
    await expect(repo.listAudit(manager)).rejects.toThrow(/not allowed/);
    const own = await repo.listSales(cashier);
    expect(own.every((s) => s.cashierName === "Musu K.")).toBe(true);
  });

  it("3: important actions appear in the audit log", async () => {
    await repo.setExchangeRate(owner, 18600);
    const log = await repo.listAudit(owner);
    expect(log[0].action).toBe("settings.exchange_rate");
    const actions = new Set(log.map((a) => a.action));
    for (const a of [
      "sale.completed",
      "purchase.received",
      "stock.adjustment",
      "return.approved",
      "expense.recorded",
      "shift.closed",
      "auth.sign_in",
    ]) {
      expect(actions.has(a)).toBe(true);
    }
  });
});

describe("persistence", () => {
  it("survives a reload and Reset demo restores the seed", async () => {
    const { variation } = await inStock(cashier);
    await repo.recordSale(cashier, {
      requestId: "persist",
      saleCurrency: "USD",
      lines: [{ variationId: variation.id, qty: 1 }],
      discount: 0,
      payments: [{ method: "cash_usd", amount: variation.priceUsd }],
    });
    const reloaded = makeRepo(storage);
    const s = { userId: cashier.userId };
    expect((await findVariationIn(reloaded, s, variation.sku)).stock).toBe(variation.stock - 1);
    await reloaded.resetDemo();
    expect((await findVariationIn(reloaded, s, variation.sku)).stock).toBe(variation.stock);
  });
});

async function findVariationIn(r: LocalRepository, s: Session, sku: string) {
  for (const p of await r.listCatalogue(s))
    for (const v of p.variations) if (v.sku === sku) return v;
  throw new Error(sku);
}

describe("product photos", () => {
  const PNG =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

  async function inputFor(s: Session, name: string) {
    const p = (await repo.listCatalogue(s)).find((x) => x.name === name)!;
    return {
      p,
      input: {
        id: p.id,
        name: p.name,
        sku: p.sku,
        categoryId: p.categoryId,
        reorderLevel: p.reorderLevel,
        active: p.active,
        variations: p.variations.map((v) => ({
          id: v.id,
          size: v.size,
          colour: v.colour,
          colourHex: v.colourHex,
          sku: v.sku,
          barcode: v.barcode,
          priceUsd: v.priceUsd,
          priceLrd: v.priceLrd,
          active: v.active,
        })),
      },
    };
  }

  it("sets, keeps and removes a photo, and refuses anything that is not a small image", async () => {
    const { input } = await inputFor(manager, "Baseball Cap");
    await repo.saveProduct(manager, { ...input, photo: PNG });
    expect((await inputFor(manager, "Baseball Cap")).p.photo).toBe(PNG);

    // Leaving photo out keeps it.
    await repo.saveProduct(manager, { ...input, description: "Adjustable strap" });
    expect((await inputFor(manager, "Baseball Cap")).p.photo).toBe(PNG);

    await expect(
      repo.saveProduct(manager, { ...input, photo: "javascript:alert(1)" }),
    ).rejects.toThrow(/photo/);
    await expect(
      repo.saveProduct(manager, { ...input, photo: `${PNG}${"A".repeat(300_000)}` }),
    ).rejects.toThrow(/photo/);

    await repo.saveProduct(manager, { ...input, photo: null });
    expect((await inputFor(manager, "Baseball Cap")).p.photo).toBeUndefined();

    const log = await repo.listAudit(owner);
    expect(log.some((e) => e.detail.includes("photo updated"))).toBe(true);
    expect(log.some((e) => e.detail.includes("photo removed"))).toBe(true);
  });
});

describe("top sellers", () => {
  it("ranks products by units sold in the range, matching a recount of the sales", async () => {
    const range = { from: new Date("2026-12-01T00:00:00Z"), to: new Date("2026-12-22T00:00:00Z") };
    const m = await repo.getDashboardMetrics(owner, range, "USD");
    expect(m.topSellers.length).toBe(4);
    const units = new Map<string, number>();
    for (const s of await repo.listSales(owner, { range }))
      for (const i of s.items) units.set(i.productName, (units.get(i.productName) ?? 0) + i.qty);
    const recount = [...units.values()].sort((a, b) => b - a).slice(0, 4);
    expect(m.topSellers.map((t) => t.units)).toEqual(recount);
    for (const t of m.topSellers) expect(units.get(t.productName)).toBe(t.units);
  });
});

describe("report headline figures", () => {
  it("are finite for every report and match the report's own totals", async () => {
    const { REPORT_GROUPS, reportInsights } = await import("@/lib/domain/reports");
    const range = { from: new Date("2026-12-01T00:00:00Z"), to: new Date("2026-12-22T00:00:00Z") };
    for (const kind of REPORT_GROUPS.flatMap((g) => g.reports.map((r) => r.kind))) {
      const table = await repo.getReport(owner, kind, range, "USD");
      const ins = reportInsights(table);
      expect(ins.highlights.length).toBeGreaterThan(0);
      for (const h of ins.highlights) expect(Number.isFinite(h.value)).toBe(true);
      if (ins.chart) {
        expect(table.columns.some((c) => c.key === ins.chart!.labelKey)).toBe(true);
        expect(table.columns.some((c) => c.key === ins.chart!.valueKey)).toBe(true);
      }
    }
    const daily = await repo.getReport(owner, "sales_daily", range, "USD");
    expect(reportInsights(daily).highlights[0]).toMatchObject({
      label: "Net sales",
      value: daily.totals!.net,
    });
    const profit = await repo.getReport(owner, "profit", range, "LRD");
    const net = profit.rows.find((r) => r.line === "Net operating result")!.amount;
    expect(reportInsights(profit).highlights.at(-1)).toMatchObject({
      value: net,
      currency: "LRD",
    });
  });
});
