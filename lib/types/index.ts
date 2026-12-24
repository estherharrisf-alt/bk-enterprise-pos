/**
 * Domain types for BK's Perfect Fit Collections.
 *
 * Money rule: every amount is an integer in the minor unit of its currency.
 *   USD → cents (2500 = $25.00)
 *   LRD → whole Liberian dollars (4600 = L$4,600)
 * Exchange rates are integers in hundredths of LRD per 1 USD (18500 = 185.00).
 * Nothing here is a floating-point amount.
 */

export type ID = string;
/** ISO-8601 UTC timestamp. Displayed in Africa/Monrovia time. */
export type Timestamp = string;
/** Integer minor units of a given currency (see file header). */
export type Minor = number;
/** Integer hundredths of LRD per 1 USD. */
export type RateHundredths = number;

export type Currency = "USD" | "LRD";

interface Stamped {
  id: ID;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/* ───────────── Users & roles ───────────── */

export type Role = "owner" | "manager" | "cashier" | "storekeeper";

export interface User extends Stamped {
  name: string;
  username: string;
  /** Demo only — never store a plain PIN in the real build. */
  pin: string;
  role: Role;
  active: boolean;
}

/* ───────────── Catalogue ───────────── */

export interface Category extends Stamped {
  name: string;
}

export interface Product extends Stamped {
  name: string;
  sku: string;
  categoryId: ID;
  brand?: string;
  description?: string;
  /** Per-variation reorder level. */
  reorderLevel: number;
  active: boolean;
  /**
   * Optional product photo as a small JPEG data URL (resized in the browser).
   * Without one, screens draw an illustration from the product type and colour.
   */
  photo?: string;
}

export interface ProductVariation extends Stamped {
  productId: ID;
  size: string;
  colour: string;
  /** Hex used for the colour swatch in the POS picker. */
  colourHex: string;
  sku: string;
  barcode: string;
  priceUsd: Minor;
  priceLrd: Minor;
  /** Weighted-average unit cost in USD cents. Stock itself is never stored here. */
  avgCostUsd: Minor;
  active: boolean;
}

/* ───────────── Stock ledger ───────────── */

export type MovementType =
  "opening" | "purchase" | "sale" | "return" | "supplier_return" | "adjustment" | "correction";

export interface StockMovement {
  id: ID;
  variationId: ID;
  type: MovementType;
  /** Signed: positive raises stock, negative lowers it. */
  quantity: number;
  /** Receipt no., purchase ref, return ref, adjustment ref… */
  reference: string;
  /** Id of the source record (sale, purchase, return, adjustment). */
  sourceId?: ID;
  previousQty: number;
  resultingQty: number;
  reason?: string;
  userId: ID;
  timestamp: Timestamp;
}

/* ───────────── Suppliers & purchases ───────────── */

export interface Supplier extends Stamped {
  name: string;
  contactName: string;
  phone: string;
  /** Balance owed before the demo history starts, USD cents. */
  openingBalanceUsd: Minor;
}

export type PurchaseStatus = "draft" | "partially_received" | "received";

export interface PurchaseItem {
  id: ID;
  variationId: ID;
  qtyOrdered: number;
  qtyReceived: number;
  /** USD cents. */
  unitCostUsd: Minor;
}

export interface Purchase extends Stamped {
  supplierId: ID;
  invoiceRef: string;
  date: Timestamp;
  items: PurchaseItem[];
  /** Freight, duty, clearing — USD cents, spread over received units by value. */
  landedCostUsd: Minor;
  status: PurchaseStatus;
  createdBy: ID;
}

export interface SupplierPayment {
  id: ID;
  supplierId: ID;
  purchaseId?: ID;
  /** Paid in USD cents, from a USD account. */
  amountUsd: Minor;
  accountId: ID;
  reference: string;
  userId: ID;
  timestamp: Timestamp;
}

/* ───────────── Customers ───────────── */

export interface Customer extends Stamped {
  name: string;
  phone: string;
  /** In LRD. 0 = no credit allowed. */
  creditLimitLrd: Minor;
}

export type CustomerEntryType = "opening" | "credit_sale" | "payment" | "store_credit";

/** Customer account ledger, kept in LRD. Positive = customer owes the shop. */
export interface CustomerEntry {
  id: ID;
  customerId: ID;
  type: CustomerEntryType;
  amountLrd: Minor;
  reference: string;
  sourceId?: ID;
  userId: ID;
  timestamp: Timestamp;
}

/* ───────────── Sales ───────────── */

export type PaymentMethod =
  "cash_usd" | "cash_lrd" | "orange_money" | "mtn_momo" | "card" | "credit";

export interface SaleItem {
  id: ID;
  variationId: ID;
  /** Frozen at the time of sale so later edits never rewrite history. */
  productName: string;
  size: string;
  colour: string;
  sku: string;
  categoryId: ID;
  qty: number;
  /** In the sale currency. */
  unitPrice: Minor;
  /** USD cents, weighted-average cost at the moment of sale. */
  unitCostUsd: Minor;
  /** Line share of the sale discount, in the sale currency. */
  discount: Minor;
}

export interface SalePayment {
  id: ID;
  method: PaymentMethod;
  /** Amount in the payment's own currency. */
  amount: Minor;
  currency: Currency;
  /** Rate used to convert into the sale currency (same as the sale's rate). */
  rate: RateHundredths;
  /** Value of this payment in the sale currency. */
  amountInSaleCurrency: Minor;
  reference?: string;
}

export interface Sale extends Stamped {
  receiptNo: string;
  /** Client-generated id that makes a repeated submit idempotent. */
  requestId: string;
  cashierId: ID;
  shiftId?: ID;
  customerId?: ID;
  saleCurrency: Currency;
  exchangeRate: RateHundredths;
  items: SaleItem[];
  subtotal: Minor;
  discount: Minor;
  total: Minor;
  payments: SalePayment[];
  /** Sum of payments in sale currency. */
  paid: Minor;
  /** Given back in cash, in the sale currency. */
  change: Minor;
  timestamp: Timestamp;
}

/* ───────────── Returns ───────────── */

export type ReturnOutcome = "refund" | "exchange" | "store_credit";
export type ReturnStatus = "pending" | "approved" | "rejected";
export type ReturnCondition = "sellable" | "damaged";

export interface ReturnItem {
  id: ID;
  saleItemId: ID;
  variationId: ID;
  qty: number;
  /** Value credited back, in the sale currency (unit price less line discount share). */
  value: Minor;
  /** USD cents — cost that comes back into stock if restocked. */
  unitCostUsd: Minor;
}

export interface Return extends Stamped {
  returnNo: string;
  saleId: ID;
  currency: Currency;
  exchangeRate: RateHundredths;
  items: ReturnItem[];
  reason: string;
  condition: ReturnCondition;
  outcome: ReturnOutcome;
  /** For refunds: which drawer/wallet pays it out. */
  refundMethod?: PaymentMethod;
  customerId?: ID;
  status: ReturnStatus;
  requestedBy: ID;
  approvedBy?: ID;
  decidedAt?: Timestamp;
  inspectionNote?: string;
  timestamp: Timestamp;
}

/* ───────────── Expenses & money accounts ───────────── */

export const EXPENSE_CATEGORIES = [
  "Rent",
  "Electricity",
  "Water",
  "Internet",
  "Salaries",
  "Transport",
  "Shipping",
  "Packaging",
  "Repairs",
  "Other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface Expense extends Stamped {
  date: Timestamp;
  category: ExpenseCategory;
  description: string;
  amount: Minor;
  currency: Currency;
  /** Rate on the day, kept for reporting in one currency. */
  exchangeRate: RateHundredths;
  method: PaymentMethod;
  accountId: ID;
  userId: ID;
}

export type AccountKind = "cash_usd" | "cash_lrd" | "orange_money" | "mtn_momo" | "card" | "bank";

export interface FinancialAccount extends Stamped {
  name: string;
  kind: AccountKind;
  currency: Currency;
}

export type AccountEntryType =
  | "opening"
  | "sale_payment"
  | "change_given"
  | "refund"
  | "expense"
  | "supplier_payment"
  | "customer_payment"
  | "transfer"
  | "owner_capital"
  | "cashup_difference";

/** Money-account ledger. Balances are the sum of entries, never an edited field. */
export interface AccountEntry {
  id: ID;
  accountId: ID;
  type: AccountEntryType;
  /** Signed, in the account's currency. */
  amount: Minor;
  reference: string;
  sourceId?: ID;
  /** Set when the entry happened inside a till shift; drives cash-up expected figures. */
  shiftId?: ID;
  userId: ID;
  timestamp: Timestamp;
}

/* ───────────── Till shifts ───────────── */

/** Channels counted at cash-up. Each is counted in its own currency, never converted. */
export type CashUpChannel = "cash_usd" | "cash_lrd" | "orange_money" | "mtn_momo" | "card";

export interface ChannelCount {
  channel: CashUpChannel;
  currency: Currency;
  expected: Minor;
  counted: Minor;
  difference: Minor;
}

export interface TillShift extends Stamped {
  till: string;
  userId: ID;
  openedAt: Timestamp;
  closedAt?: Timestamp;
  openingFloatUsd: Minor;
  openingFloatLrd: Minor;
  counts?: ChannelCount[];
  /** Saved note-count for LRD, denomination → count. */
  lrdNotes?: Record<string, number>;
  note?: string;
  status: "open" | "closed";
}

/* ───────────── Settings, rates, audit ───────────── */

export interface ExchangeRate {
  id: ID;
  /** Date the rate took effect. */
  effectiveAt: Timestamp;
  usdToLrd: RateHundredths;
  setBy: ID;
}

export interface AuditLog {
  id: ID;
  userId: ID;
  action: string;
  entity: string;
  entityId?: ID;
  detail: string;
  timestamp: Timestamp;
}

export interface BusinessSettings {
  name: string;
  slogan: string;
  address: string;
  phones: string[];
  logoPath: string;
  receiptFooter: string;
  returnPolicy: string;
  timezone: "Africa/Monrovia";
  till: string;
  /** Rate in force for new sales. History is in `exchangeRates`. */
  currentRate: RateHundredths;
  /** Owner-only switch. Off = selling more than available is blocked. */
  allowOversell: boolean;
  /** Max discount as % of subtotal, per role. 100 = unlimited. */
  discountLimitPct: Record<Role, number>;
}

/* ───────────── The whole store ───────────── */

export interface StoreData {
  schemaVersion: number;
  seededAt: Timestamp;
  users: User[];
  categories: Category[];
  products: Product[];
  variations: ProductVariation[];
  movements: StockMovement[];
  suppliers: Supplier[];
  purchases: Purchase[];
  supplierPayments: SupplierPayment[];
  customers: Customer[];
  customerEntries: CustomerEntry[];
  sales: Sale[];
  returns: Return[];
  expenses: Expense[];
  accounts: FinancialAccount[];
  accountEntries: AccountEntry[];
  shifts: TillShift[];
  exchangeRates: ExchangeRate[];
  audit: AuditLog[];
  settings: BusinessSettings;
  counters: { receipts: Record<string, number>; returns: number; adjustments: number };
}
