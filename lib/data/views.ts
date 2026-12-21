/**
 * Read models returned by the repository. They are derived from the store on
 * every read (stock from the ledger, balances from entries) and redact cost
 * figures for roles that may not see them.
 */
import type {
  AccountEntry,
  AuditLog,
  BusinessSettings,
  Category,
  Customer,
  CustomerEntry,
  Expense,
  FinancialAccount,
  ID,
  Minor,
  Product,
  ProductVariation,
  Purchase,
  Return,
  Role,
  Sale,
  SaleItem,
  StockMovement,
  StoreData,
  Supplier,
  SupplierPayment,
  TillShift,
  User,
} from "@/lib/types";
import { can } from "@/lib/domain/permissions";
import { stockLevels, stockStatus, type StockStatus } from "@/lib/domain/stock";
import {
  accountBalance,
  customerBalance,
  purchasePayableUsd,
  returnedQty,
  supplierBalanceUsd,
} from "./ops";

export type PublicUser = Omit<User, "pin">;

export function publicUser(u: User): PublicUser {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { pin, ...rest } = u;
  return rest;
}

export interface VariationView extends Omit<ProductVariation, "avgCostUsd"> {
  /** Null when the viewer may not see costs. */
  avgCostUsd: Minor | null;
  stock: number;
  status: StockStatus;
}

export interface CatalogueProduct extends Product {
  categoryName: string;
  variations: VariationView[];
  totalStock: number;
  /** Variations at or below reorder level, or out. */
  lowCount: number;
  outCount: number;
}

export function catalogueView(d: StoreData, role: Role): CatalogueProduct[] {
  const levels = stockLevels(d.movements);
  const showCost = can(role, "costs.view");
  const cats = new Map(d.categories.map((c) => [c.id, c.name]));
  const byProduct = new Map<ID, ProductVariation[]>();
  for (const v of d.variations) {
    const list = byProduct.get(v.productId) ?? [];
    list.push(v);
    byProduct.set(v.productId, list);
  }
  return d.products
    .map((p) => {
      const variations: VariationView[] = (byProduct.get(p.id) ?? []).map((v) => {
        const stock = levels.get(v.id) ?? 0;
        return {
          ...v,
          avgCostUsd: showCost ? v.avgCostUsd : null,
          stock,
          status: stockStatus(stock, p.reorderLevel),
        };
      });
      const active = variations.filter((v) => v.active);
      return {
        ...p,
        categoryName: cats.get(p.categoryId) ?? "—",
        variations,
        totalStock: active.reduce((a, v) => a + v.stock, 0),
        lowCount: active.filter((v) => v.status === "low").length,
        outCount: active.filter((v) => v.status === "out").length,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface SaleItemView extends Omit<SaleItem, "unitCostUsd"> {
  unitCostUsd: Minor | null;
  returnedQty: number;
}

export interface SaleView extends Omit<Sale, "items" | "requestId"> {
  items: SaleItemView[];
  cashierName: string;
  customerName?: string;
  returnIds: ID[];
}

export function saleView(d: StoreData, s: Sale, role: Role): SaleView {
  const showCost = can(role, "costs.view");
  const users = d.users;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { requestId, ...rest } = s;
  return {
    ...rest,
    items: s.items.map((i) => ({
      ...i,
      unitCostUsd: showCost ? i.unitCostUsd : null,
      returnedQty: returnedQty(d, i.id),
    })),
    cashierName: users.find((u) => u.id === s.cashierId)?.name ?? "—",
    customerName: s.customerId ? d.customers.find((c) => c.id === s.customerId)?.name : undefined,
    returnIds: d.returns.filter((r) => r.saleId === s.id).map((r) => r.id),
  };
}

export interface MovementView extends StockMovement {
  productName: string;
  size: string;
  colour: string;
  sku: string;
  userName: string;
}

export function movementViews(d: StoreData): MovementView[] {
  const vars = new Map(d.variations.map((v) => [v.id, v]));
  const prods = new Map(d.products.map((p) => [p.id, p]));
  const users = new Map(d.users.map((u) => [u.id, u.name]));
  return d.movements.map((m) => {
    const v = vars.get(m.variationId);
    const p = v ? prods.get(v.productId) : undefined;
    return {
      ...m,
      productName: p?.name ?? "—",
      size: v?.size ?? "",
      colour: v?.colour ?? "",
      sku: v?.sku ?? "",
      userName: users.get(m.userId) ?? "—",
    };
  });
}

export interface SupplierView extends Supplier {
  balanceUsd: Minor;
  purchaseCount: number;
  openPurchases: number;
}

export function supplierViews(d: StoreData): SupplierView[] {
  return d.suppliers.map((s) => {
    const ps = d.purchases.filter((p) => p.supplierId === s.id);
    return {
      ...s,
      balanceUsd: supplierBalanceUsd(d, s.id),
      purchaseCount: ps.length,
      openPurchases: ps.filter((p) => p.status !== "received").length,
    };
  });
}

export interface PurchaseItemView {
  id: ID;
  variationId: ID;
  productName: string;
  size: string;
  colour: string;
  sku: string;
  qtyOrdered: number;
  qtyReceived: number;
  unitCostUsd: Minor;
}

export interface PurchaseView extends Omit<Purchase, "items"> {
  supplierName: string;
  items: PurchaseItemView[];
  orderedValueUsd: Minor;
  payableUsd: Minor;
  paidUsd: Minor;
  createdByName: string;
}

export function purchaseViews(d: StoreData): PurchaseView[] {
  const vars = new Map(d.variations.map((v) => [v.id, v]));
  const prods = new Map(d.products.map((p) => [p.id, p]));
  return d.purchases.map((p) => ({
    ...p,
    supplierName: d.suppliers.find((s) => s.id === p.supplierId)?.name ?? "—",
    createdByName: d.users.find((u) => u.id === p.createdBy)?.name ?? "—",
    items: p.items.map((i) => {
      const v = vars.get(i.variationId);
      return {
        ...i,
        productName: (v && prods.get(v.productId)?.name) ?? "—",
        size: v?.size ?? "",
        colour: v?.colour ?? "",
        sku: v?.sku ?? "",
      };
    }),
    orderedValueUsd:
      p.items.reduce((a, i) => a + i.qtyOrdered * i.unitCostUsd, 0) + p.landedCostUsd,
    payableUsd: purchasePayableUsd(p),
    paidUsd: d.supplierPayments
      .filter((x) => x.purchaseId === p.id)
      .reduce((a, x) => a + x.amountUsd, 0),
  }));
}

export interface SupplierPaymentView extends SupplierPayment {
  supplierName: string;
  accountName: string;
}

export interface CustomerView extends Customer {
  balanceLrd: Minor;
  saleCount: number;
}

export function customerViews(d: StoreData): CustomerView[] {
  return d.customers.map((c) => ({
    ...c,
    balanceLrd: customerBalance(d, c.id),
    saleCount: d.sales.filter((s) => s.customerId === c.id).length,
  }));
}

export interface CustomerEntryView extends CustomerEntry {
  userName: string;
}

export interface ReturnView extends Return {
  receiptNo: string;
  customerName?: string;
  requestedByName: string;
  approvedByName?: string;
  value: Minor;
  lines: { productName: string; size: string; colour: string; qty: number; value: Minor }[];
}

export function returnViews(d: StoreData): ReturnView[] {
  const users = new Map(d.users.map((u) => [u.id, u.name]));
  return d.returns.map((r) => {
    const sale = d.sales.find((s) => s.id === r.saleId);
    return {
      ...r,
      receiptNo: sale?.receiptNo ?? "—",
      customerName: r.customerId ? d.customers.find((c) => c.id === r.customerId)?.name : undefined,
      requestedByName: users.get(r.requestedBy) ?? "—",
      approvedByName: r.approvedBy ? users.get(r.approvedBy) : undefined,
      value: r.items.reduce((a, i) => a + i.value, 0),
      lines: r.items.map((i) => {
        const si = sale?.items.find((x) => x.id === i.saleItemId);
        return {
          productName: si?.productName ?? "—",
          size: si?.size ?? "",
          colour: si?.colour ?? "",
          qty: i.qty,
          value: i.value,
        };
      }),
    };
  });
}

export interface ExpenseView extends Expense {
  accountName: string;
  userName: string;
}

export function expenseViews(d: StoreData): ExpenseView[] {
  return d.expenses.map((e) => ({
    ...e,
    accountName: d.accounts.find((a) => a.id === e.accountId)?.name ?? "—",
    userName: d.users.find((u) => u.id === e.userId)?.name ?? "—",
  }));
}

export interface AccountView extends FinancialAccount {
  balance: Minor;
}

export function accountViews(d: StoreData): AccountView[] {
  return d.accounts.map((a) => ({ ...a, balance: accountBalance(d, a.id) }));
}

export interface AccountEntryView extends AccountEntry {
  accountName: string;
  currency: FinancialAccount["currency"];
  userName: string;
}

export interface ShiftView extends TillShift {
  userName: string;
  salesCount: number;
}

export interface ShiftSummary {
  shift: ShiftView;
  expected: Record<"cash_usd" | "cash_lrd" | "orange_money" | "mtn_momo" | "card", Minor>;
  salesCount: number;
  /** Credit sales in each currency — they are owed, not in any drawer. */
  creditUsd: Minor;
  creditLrd: Minor;
}

export interface AuditView extends AuditLog {
  userName: string;
}

export type { BusinessSettings, Category };
