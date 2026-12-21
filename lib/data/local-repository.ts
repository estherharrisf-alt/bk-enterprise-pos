/**
 * Browser implementation of `Repository`, backed by one versioned JSON
 * document in localStorage. Every write: read → copy → apply → save once.
 * If the operation throws, nothing is saved.
 */
import type { StoreData, User } from "@/lib/types";
import { assertCan } from "@/lib/domain/permissions";
import { expectedByChannel } from "@/lib/domain/cashup";
import { dashboardMetrics } from "@/lib/domain/metrics";
import { buildReport } from "@/lib/domain/reports";
import { inRange } from "@/lib/domain/time";
import * as ops from "./ops";
import { DomainError, type Ctx } from "./ops";
import type { Repository, Session } from "./repository";
import { SCHEMA_VERSION, createSeed } from "./seed";
import {
  accountViews,
  catalogueView,
  customerViews,
  expenseViews,
  movementViews,
  publicUser,
  purchaseViews,
  returnViews,
  saleView,
  supplierViews,
  type ShiftView,
} from "./views";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const STORAGE_KEY = "bk-perfect-fit/demo-store";

/** Newest first; records written at the same instant keep their write order (latest first). */
function newestFirst<T>(items: readonly T[], time: (t: T) => string): T[] {
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => time(b.item).localeCompare(time(a.item)) || b.i - a.i)
    .map((x) => x.item);
}

export interface LocalRepositoryOptions {
  storage: StorageLike;
  now?: () => Date;
  newId?: () => string;
  /** Override the seed (tests). */
  seed?: (now: Date) => StoreData;
}

export class LocalRepository implements Repository {
  private storage: StorageLike;
  private now: () => Date;
  private newId: () => string;
  private seed: (now: Date) => StoreData;
  private cache: { raw: string; data: StoreData } | null = null;
  private listeners = new Set<() => void>();

  constructor(opts: LocalRepositoryOptions) {
    this.storage = opts.storage;
    this.now = opts.now ?? (() => new Date());
    this.newId = opts.newId ?? (() => crypto.randomUUID());
    this.seed = opts.seed ?? ((now) => createSeed(now));
  }

  /* ───────── storage plumbing ───────── */

  private read(): StoreData {
    const raw = this.storage.getItem(STORAGE_KEY);
    if (raw && this.cache && this.cache.raw === raw) return this.cache.data;
    if (raw) {
      try {
        const data = JSON.parse(raw) as StoreData;
        if (data.schemaVersion === SCHEMA_VERSION) {
          this.cache = { raw, data };
          return data;
        }
      } catch {
        // Corrupt document: fall through and reseed.
      }
    }
    return this.writeFresh();
  }

  private writeFresh(): StoreData {
    const data = this.seed(this.now());
    this.save(data);
    return data;
  }

  private save(data: StoreData) {
    const raw = JSON.stringify(data);
    try {
      this.storage.setItem(STORAGE_KEY, raw);
    } catch {
      throw new DomainError(
        "The browser refused to save (storage full). Use “Reset demo” to start again.",
      );
    }
    this.cache = { raw, data };
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  private actorOf(d: StoreData, session: Session): User {
    const u = d.users.find((x) => x.id === session.userId);
    if (!u || !u.active) throw new DomainError("Your session has ended. Please sign in again.");
    return u;
  }

  private ctx(d: StoreData, session: Session): Ctx {
    return { actor: this.actorOf(d, session), now: this.now().toISOString(), id: this.newId };
  }

  /** Apply `fn` to a copy of the store and commit only if it succeeds. */
  private async mutate<T>(session: Session, fn: (d: StoreData, ctx: Ctx) => T): Promise<T> {
    const draft = structuredClone(this.read());
    const result = fn(draft, this.ctx(draft, session));
    this.save(draft);
    this.emit();
    return result;
  }

  private async view<T>(session: Session, fn: (d: StoreData, actor: User) => T): Promise<T> {
    const d = this.read();
    return fn(d, this.actorOf(d, session));
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === null) {
        this.cache = null;
        listener();
      }
    };
    if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
    return () => {
      this.listeners.delete(listener);
      if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
    };
  }

  async resetDemo() {
    this.storage.removeItem(STORAGE_KEY);
    this.cache = null;
    this.writeFresh();
    this.emit();
  }

  /* ───────── auth ───────── */

  async listDemoUsers() {
    return this.read().users.map((u) => ({ ...publicUser(u), demoPin: u.pin }));
  }

  async signIn(username: string, pin: string) {
    const d = this.read();
    const u = d.users.find((x) => x.username.toLowerCase() === username.trim().toLowerCase());
    if (!u || u.pin !== pin.trim()) throw new DomainError("Username or PIN is not right.");
    if (!u.active) throw new DomainError("This user has been deactivated. Ask the owner.");
    await this.mutate({ userId: u.id }, (draft, ctx) =>
      ops.audit(draft, ctx, "auth.sign_in", "user", `${u.name} signed in`, u.id),
    );
    return publicUser(u);
  }

  async getUser(session: Session) {
    return this.view(session, (_d, u) => publicUser(u));
  }

  /* ───────── settings ───────── */

  async getSettings() {
    return this.read().settings;
  }

  async updateSettings(session: Session, patch: Parameters<typeof ops.updateSettings>[2]) {
    await this.mutate(session, (d, ctx) => ops.updateSettings(d, ctx, patch));
  }

  async setExchangeRate(session: Session, rate: number) {
    await this.mutate(session, (d, ctx) => ops.setExchangeRate(d, ctx, rate));
  }

  async listExchangeRates(session: Session) {
    return this.view(session, (d) =>
      [...d.exchangeRates]
        .sort((a, b) => b.effectiveAt.localeCompare(a.effectiveAt))
        .map((r) => ({ ...r, setByName: d.users.find((u) => u.id === r.setBy)?.name ?? "—" })),
    );
  }

  async listUsers(session: Session) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "settings.manage");
      return d.users.map(publicUser);
    });
  }

  async setUserActive(session: Session, userId: string, active: boolean) {
    await this.mutate(session, (d, ctx) => ops.setUserActive(d, ctx, userId, active));
  }

  async resetUserPin(session: Session, userId: string, pin: string) {
    await this.mutate(session, (d, ctx) => ops.resetUserPin(d, ctx, userId, pin));
  }

  /* ───────── catalogue & stock ───────── */

  async listCategories() {
    return [...this.read().categories];
  }

  async addCategory(session: Session, name: string) {
    await this.mutate(session, (d, ctx) => ops.addCategory(d, ctx, name));
  }

  async renameCategory(session: Session, id: string, name: string) {
    await this.mutate(session, (d, ctx) => ops.renameCategory(d, ctx, id, name));
  }

  async listCatalogue(session: Session) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "products.view");
      return catalogueView(d, u.role);
    });
  }

  async saveProduct(session: Session, input: ops.ProductInput) {
    return this.mutate(session, (d, ctx) => ops.saveProduct(d, ctx, input).id);
  }

  async listMovements(session: Session, filter: Parameters<Repository["listMovements"]>[1] = {}) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "stock.view");
      return newestFirst(
        movementViews(d)
          .filter((m) => !filter.variationId || m.variationId === filter.variationId)
          .filter((m) => !filter.range || inRange(m.timestamp, filter.range)),
        (m) => m.timestamp,
      );
    });
  }

  async adjustStock(session: Session, input: ops.AdjustmentInput) {
    await this.mutate(session, (d, ctx) => ops.adjustStock(d, ctx, input));
  }

  /* ───────── suppliers & purchases ───────── */

  async listSuppliers(session: Session) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "purchases.view");
      return supplierViews(d).sort((a, b) => a.name.localeCompare(b.name));
    });
  }

  async saveSupplier(session: Session, input: Parameters<Repository["saveSupplier"]>[1]) {
    return this.mutate(session, (d, ctx) => ops.saveSupplier(d, ctx, input).id);
  }

  async listPurchases(session: Session) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "purchases.view");
      return purchaseViews(d).sort((a, b) => b.date.localeCompare(a.date));
    });
  }

  async createPurchase(session: Session, draft: ops.PurchaseDraft) {
    return this.mutate(session, (d, ctx) => ops.createPurchase(d, ctx, draft).id);
  }

  async receivePurchase(
    session: Session,
    purchaseId: string,
    lines: { itemId: string; qty: number }[],
  ) {
    await this.mutate(session, (d, ctx) => ops.receivePurchase(d, ctx, purchaseId, lines));
  }

  async paySupplier(session: Session, input: Parameters<Repository["paySupplier"]>[1]) {
    await this.mutate(session, (d, ctx) => ops.paySupplier(d, ctx, input));
  }

  async listSupplierPayments(session: Session) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "purchases.view");
      return d.supplierPayments
        .map((p) => ({
          ...p,
          supplierName: d.suppliers.find((s) => s.id === p.supplierId)?.name ?? "—",
          accountName: d.accounts.find((a) => a.id === p.accountId)?.name ?? "—",
        }))
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    });
  }

  /* ───────── customers ───────── */

  async listCustomers(session: Session) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "customers.view");
      return customerViews(d).sort((a, b) => a.name.localeCompare(b.name));
    });
  }

  async saveCustomer(session: Session, input: Parameters<Repository["saveCustomer"]>[1]) {
    return this.mutate(session, (d, ctx) => ops.saveCustomer(d, ctx, input).id);
  }

  async recordCustomerPayment(
    session: Session,
    input: Parameters<Repository["recordCustomerPayment"]>[1],
  ) {
    await this.mutate(session, (d, ctx) => ops.recordCustomerPayment(d, ctx, input));
  }

  async listCustomerEntries(session: Session, customerId: string) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "customers.view");
      return d.customerEntries
        .filter((e) => e.customerId === customerId)
        .map((e) => ({ ...e, userName: d.users.find((x) => x.id === e.userId)?.name ?? "—" }))
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    });
  }

  /* ───────── sales ───────── */

  async recordSale(session: Session, draft: ops.SaleDraft) {
    // A duplicate submit returns the first sale without writing anything.
    const existing = this.read().sales.find((s) => s.requestId === draft.requestId);
    if (existing) {
      return this.view(session, (d, u) => ({
        sale: saleView(d, existing, u.role),
        duplicate: true,
      }));
    }
    const result = await this.mutate(session, (d, ctx) => ops.recordSale(d, ctx, draft));
    return this.view(session, (d, u) => ({
      sale: saleView(
        d,
        d.sales.find((s) => s.id === result.sale.id)!,
        u.role,
      ),
      duplicate: result.duplicate,
    }));
  }

  async listSales(session: Session, filter: { range?: Parameters<typeof inRange>[1] } = {}) {
    return this.view(session, (d, u) => {
      const all = u.role !== "cashier" && u.role !== "storekeeper";
      if (all) assertCan(u.role, "sales.view_all");
      else assertCan(u.role, "sales.view_own");
      return newestFirst(
        d.sales.filter(
          (s) =>
            (all || s.cashierId === u.id) && (!filter.range || inRange(s.timestamp, filter.range)),
        ),
        (s) => s.timestamp,
      ).map((s) => saleView(d, s, u.role));
    });
  }

  async getSale(session: Session, id: string) {
    return this.view(session, (d, u) => {
      const s = d.sales.find((x) => x.id === id);
      if (!s) throw new DomainError("Sale not found.");
      if (s.cashierId !== u.id) assertCan(u.role, "sales.view_all");
      else assertCan(u.role, "sales.view_own");
      return saleView(d, s, u.role);
    });
  }

  /* ───────── shifts ───────── */

  async getOpenShift(session: Session) {
    return this.view(session, (d, u) => ops.openShiftFor(d, u.id) ?? null);
  }

  async openShift(session: Session, floats: { usd: number; lrd: number }) {
    await this.mutate(session, (d, ctx) => ops.openShift(d, ctx, floats));
  }

  private shiftView(d: StoreData, s: StoreData["shifts"][number]): ShiftView {
    return {
      ...s,
      userName: d.users.find((u) => u.id === s.userId)?.name ?? "—",
      salesCount: d.sales.filter((x) => x.shiftId === s.id).length,
    };
  }

  async getShiftSummary(session: Session, shiftId: string) {
    return this.view(session, (d, u) => {
      const s = d.shifts.find((x) => x.id === shiftId);
      if (!s) throw new DomainError("Shift not found.");
      if (s.userId !== u.id) assertCan(u.role, "shift.review_all");
      const sales = d.sales.filter((x) => x.shiftId === s.id);
      let creditUsd = 0;
      let creditLrd = 0;
      for (const sale of sales) {
        for (const p of sale.payments) {
          if (p.method !== "credit") continue;
          if (p.currency === "USD") creditUsd += p.amount;
          else creditLrd += p.amount;
        }
      }
      return {
        shift: this.shiftView(d, s),
        expected: expectedByChannel(s, d.accounts, d.accountEntries),
        salesCount: sales.length,
        creditUsd,
        creditLrd,
      };
    });
  }

  async saveShiftCount(session: Session, shiftId: string, input: ops.CountInput) {
    await this.mutate(session, (d, ctx) => ops.saveShiftCount(d, ctx, shiftId, input));
  }

  async closeShift(session: Session, shiftId: string, input: ops.CountInput) {
    await this.mutate(session, (d, ctx) => ops.closeShift(d, ctx, shiftId, input));
  }

  async listShifts(session: Session) {
    return this.view(session, (d, u) => {
      const all = u.role === "owner" || u.role === "manager";
      if (!all) assertCan(u.role, "shift.own");
      return d.shifts
        .filter((s) => all || s.userId === u.id)
        .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
        .map((s) => this.shiftView(d, s));
    });
  }

  /* ───────── returns ───────── */

  async listReturns(session: Session) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "returns.create");
      return returnViews(d).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    });
  }

  async createReturn(session: Session, draft: ops.ReturnDraft) {
    return this.mutate(session, (d, ctx) => ops.createReturn(d, ctx, draft).id);
  }

  async decideReturn(
    session: Session,
    id: string,
    decision: Parameters<Repository["decideReturn"]>[2],
  ) {
    await this.mutate(session, (d, ctx) => ops.decideReturn(d, ctx, id, decision));
  }

  /* ───────── expenses & accounts ───────── */

  async listExpenses(session: Session, filter: { range?: Parameters<typeof inRange>[1] } = {}) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "expenses.manage");
      return expenseViews(d)
        .filter((e) => !filter.range || inRange(e.date, filter.range))
        .sort((a, b) => b.date.localeCompare(a.date));
    });
  }

  async recordExpense(session: Session, input: Parameters<Repository["recordExpense"]>[1]) {
    await this.mutate(session, (d, ctx) => ops.recordExpense(d, ctx, input));
  }

  async listAccounts(session: Session) {
    return this.view(session, (d, u) => {
      // Cashiers see accounts only as payment targets, never balances.
      if (u.role === "owner" || u.role === "manager") return accountViews(d);
      return d.accounts.map((a) => ({ ...a, balance: 0 }));
    });
  }

  async listAccountEntries(
    session: Session,
    filter: Parameters<Repository["listAccountEntries"]>[1] = {},
  ) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "accounts.view");
      return newestFirst(
        d.accountEntries.filter(
          (e) =>
            (!filter.accountId || e.accountId === filter.accountId) &&
            (!filter.range || inRange(e.timestamp, filter.range)),
        ),
        (e) => e.timestamp,
      ).map((e) => {
        const acc = d.accounts.find((a) => a.id === e.accountId);
        return {
          ...e,
          accountName: acc?.name ?? "—",
          currency: acc?.currency ?? "USD",
          userName: d.users.find((x) => x.id === e.userId)?.name ?? "—",
        };
      });
    });
  }

  async transferBetweenAccounts(
    session: Session,
    input: Parameters<Repository["transferBetweenAccounts"]>[1],
  ) {
    await this.mutate(session, (d, ctx) => ops.transferBetweenAccounts(d, ctx, input));
  }

  async recordOwnerCapital(
    session: Session,
    input: Parameters<Repository["recordOwnerCapital"]>[1],
  ) {
    await this.mutate(session, (d, ctx) => ops.recordOwnerCapital(d, ctx, input));
  }

  /* ───────── analytics & audit ───────── */

  async getDashboardMetrics(
    session: Session,
    range: Parameters<Repository["getDashboardMetrics"]>[1],
    currency: "USD" | "LRD",
  ) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "dashboard.view");
      return dashboardMetrics(d, range, currency, this.now());
    });
  }

  async getReport(
    session: Session,
    kind: Parameters<Repository["getReport"]>[1],
    range: Parameters<Repository["getReport"]>[2],
    currency: "USD" | "LRD",
  ) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "reports.view");
      return buildReport(d, kind, range, currency);
    });
  }

  async listAudit(session: Session) {
    return this.view(session, (d, u) => {
      assertCan(u.role, "audit.view");
      const names = new Map(d.users.map((x) => [x.id, x.name]));
      return newestFirst(d.audit, (a) => a.timestamp).map((a) => ({
        ...a,
        userName: names.get(a.userId) ?? "—",
      }));
    });
  }
}
