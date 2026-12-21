import type { Role } from "@/lib/types";

export type Permission =
  | "pos.sell"
  | "sales.view_own"
  | "sales.view_all"
  | "shift.own"
  | "shift.review_all"
  | "products.view"
  | "products.edit"
  | "prices.edit"
  | "categories.manage"
  | "costs.view"
  | "stock.view"
  | "stock.adjust"
  | "purchases.view"
  | "purchases.create"
  | "purchases.receive"
  | "purchases.pay"
  | "suppliers.manage"
  | "customers.view"
  | "customers.manage"
  | "returns.create"
  | "returns.approve"
  | "expenses.manage"
  | "reports.view"
  | "dashboard.view"
  | "accounts.view"
  | "settings.manage"
  | "audit.view";

const ALL: Permission[] = [
  "pos.sell",
  "sales.view_own",
  "sales.view_all",
  "shift.own",
  "shift.review_all",
  "products.view",
  "products.edit",
  "prices.edit",
  "categories.manage",
  "costs.view",
  "stock.view",
  "stock.adjust",
  "purchases.view",
  "purchases.create",
  "purchases.receive",
  "purchases.pay",
  "suppliers.manage",
  "customers.view",
  "customers.manage",
  "returns.create",
  "returns.approve",
  "expenses.manage",
  "reports.view",
  "dashboard.view",
  "accounts.view",
  "settings.manage",
  "audit.view",
];

/** MVP §2, applied in the UI and again in the repository. */
export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  owner: new Set(ALL),
  manager: new Set<Permission>([
    "pos.sell",
    "sales.view_own",
    "sales.view_all",
    "shift.own",
    "shift.review_all",
    "products.view",
    "products.edit",
    "prices.edit",
    "categories.manage",
    "costs.view",
    "stock.view",
    "stock.adjust",
    "purchases.view",
    "purchases.create",
    "purchases.receive",
    "purchases.pay",
    "suppliers.manage",
    "customers.view",
    "customers.manage",
    "returns.create",
    "returns.approve",
    "expenses.manage",
    "reports.view",
    "dashboard.view",
    "accounts.view",
  ]),
  cashier: new Set<Permission>([
    "pos.sell",
    "sales.view_own",
    "shift.own",
    "products.view",
    "stock.view",
    "customers.view",
  ]),
  storekeeper: new Set<Permission>([
    "products.view",
    "products.edit",
    "costs.view",
    "stock.view",
    "stock.adjust",
    "purchases.view",
    "purchases.receive",
  ]),
};

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  manager: "Manager",
  cashier: "Cashier",
  storekeeper: "Storekeeper",
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

export class PermissionError extends Error {
  constructor(role: Role, permission: Permission) {
    super(`A ${ROLE_LABEL[role].toLowerCase()} is not allowed to do this (${permission}).`);
    this.name = "PermissionError";
  }
}

export function assertCan(role: Role, permission: Permission): void {
  if (!can(role, permission)) throw new PermissionError(role, permission);
}
