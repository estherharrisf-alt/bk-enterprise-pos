/**
 * The only door between the UI and the data. The demo implements it with
 * localStorage (`LocalRepository`); the real build swaps in a Supabase
 * implementation of this same interface and the UI does not change.
 *
 * Every method is async and takes the caller's session, so permissions are
 * checked here as well as in the interface.
 */
import type {
  BusinessSettings,
  CashUpChannel,
  Category,
  ExchangeRate,
  ID,
  Minor,
  ReturnCondition,
  TillShift,
} from "@/lib/types";
import type { DateRange } from "@/lib/domain/time";
import type {
  AdjustmentInput,
  CountInput,
  ProductInput,
  PurchaseDraft,
  ReturnDraft,
  SaleDraft,
} from "./ops";
import type {
  AccountEntryView,
  AccountView,
  AuditView,
  CatalogueProduct,
  CustomerEntryView,
  CustomerView,
  ExpenseView,
  MovementView,
  PublicUser,
  PurchaseView,
  ReturnView,
  SaleView,
  ShiftSummary,
  ShiftView,
  SupplierPaymentView,
  SupplierView,
} from "./views";
import type { DashboardMetrics } from "@/lib/domain/metrics";
import type { ReportKind, ReportTable } from "@/lib/domain/reports";
import type { ExpenseCategory } from "@/lib/types";

export interface Session {
  userId: ID;
}

export interface SaleOutcome {
  sale: SaleView;
  duplicate: boolean;
}

export interface Repository {
  /* auth */
  listDemoUsers(): Promise<(PublicUser & { demoPin: string })[]>;
  signIn(username: string, pin: string): Promise<PublicUser>;
  getUser(session: Session): Promise<PublicUser>;

  /* settings, users, rates */
  getSettings(): Promise<BusinessSettings>;
  updateSettings(
    session: Session,
    patch: Parameters<typeof import("./ops").updateSettings>[2],
  ): Promise<void>;
  setExchangeRate(session: Session, rateHundredths: number): Promise<void>;
  listExchangeRates(session: Session): Promise<(ExchangeRate & { setByName: string })[]>;
  listUsers(session: Session): Promise<PublicUser[]>;
  setUserActive(session: Session, userId: ID, active: boolean): Promise<void>;
  resetUserPin(session: Session, userId: ID, pin: string): Promise<void>;

  /* catalogue */
  listCategories(): Promise<Category[]>;
  addCategory(session: Session, name: string): Promise<void>;
  renameCategory(session: Session, id: ID, name: string): Promise<void>;
  listCatalogue(session: Session): Promise<CatalogueProduct[]>;
  saveProduct(session: Session, input: ProductInput): Promise<ID>;

  /* stock */
  listMovements(
    session: Session,
    filter?: { variationId?: ID; range?: DateRange },
  ): Promise<MovementView[]>;
  adjustStock(session: Session, input: AdjustmentInput): Promise<void>;

  /* suppliers & purchases */
  listSuppliers(session: Session): Promise<SupplierView[]>;
  saveSupplier(
    session: Session,
    input: { id?: ID; name: string; contactName: string; phone: string },
  ): Promise<ID>;
  listPurchases(session: Session): Promise<PurchaseView[]>;
  createPurchase(session: Session, draft: PurchaseDraft): Promise<ID>;
  receivePurchase(
    session: Session,
    purchaseId: ID,
    lines: { itemId: ID; qty: number }[],
  ): Promise<void>;
  paySupplier(
    session: Session,
    input: { supplierId: ID; purchaseId?: ID; amountUsd: Minor; accountId: ID; reference: string },
  ): Promise<void>;
  listSupplierPayments(session: Session): Promise<SupplierPaymentView[]>;

  /* customers */
  listCustomers(session: Session): Promise<CustomerView[]>;
  saveCustomer(
    session: Session,
    input: { id?: ID; name: string; phone: string; creditLimitLrd: Minor },
  ): Promise<ID>;
  recordCustomerPayment(
    session: Session,
    input: { customerId: ID; amountLrd: Minor; accountId: ID; reference: string },
  ): Promise<void>;
  listCustomerEntries(session: Session, customerId: ID): Promise<CustomerEntryView[]>;

  /* sales */
  recordSale(session: Session, draft: SaleDraft): Promise<SaleOutcome>;
  listSales(session: Session, filter?: { range?: DateRange }): Promise<SaleView[]>;
  getSale(session: Session, id: ID): Promise<SaleView>;

  /* till shifts */
  getOpenShift(session: Session): Promise<TillShift | null>;
  openShift(session: Session, floats: { usd: Minor; lrd: Minor }): Promise<void>;
  getShiftSummary(session: Session, shiftId: ID): Promise<ShiftSummary>;
  saveShiftCount(session: Session, shiftId: ID, input: CountInput): Promise<void>;
  closeShift(session: Session, shiftId: ID, input: CountInput): Promise<void>;
  listShifts(session: Session): Promise<ShiftView[]>;

  /* returns */
  listReturns(session: Session): Promise<ReturnView[]>;
  createReturn(session: Session, draft: ReturnDraft): Promise<ID>;
  decideReturn(
    session: Session,
    id: ID,
    decision: { approve: boolean; condition: ReturnCondition; note: string },
  ): Promise<void>;

  /* expenses & money accounts */
  listExpenses(session: Session, filter?: { range?: DateRange }): Promise<ExpenseView[]>;
  recordExpense(
    session: Session,
    input: {
      date: string;
      category: ExpenseCategory;
      description: string;
      amount: Minor;
      accountId: ID;
    },
  ): Promise<void>;
  listAccounts(session: Session): Promise<AccountView[]>;
  listAccountEntries(
    session: Session,
    filter?: { accountId?: ID; range?: DateRange },
  ): Promise<AccountEntryView[]>;
  transferBetweenAccounts(
    session: Session,
    input: { fromId: ID; toId: ID; amount: Minor; reference: string },
  ): Promise<void>;
  recordOwnerCapital(
    session: Session,
    input: { accountId: ID; amount: Minor; reference: string },
  ): Promise<void>;

  /* analytics */
  getDashboardMetrics(
    session: Session,
    range: DateRange,
    currency: "USD" | "LRD",
  ): Promise<DashboardMetrics>;
  getReport(
    session: Session,
    kind: ReportKind,
    range: DateRange,
    currency: "USD" | "LRD",
  ): Promise<ReportTable>;

  /* audit */
  listAudit(session: Session): Promise<AuditView[]>;

  /* demo */
  resetDemo(): Promise<void>;
  /** Called after any write, here or in another tab. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

export type { CashUpChannel };
