import {
  BarChart3,
  Boxes,
  ClipboardList,
  History,
  LayoutDashboard,
  Package,
  Receipt,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Truck,
  Users,
  Wallet,
  Calculator,
  type LucideIcon,
} from "lucide-react";
import type { Permission } from "@/lib/domain/permissions";
import type { Role } from "@/lib/types";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  permission: Permission;
}

export const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "Selling",
    items: [
      {
        href: "/dashboard",
        label: "Overview",
        icon: LayoutDashboard,
        permission: "dashboard.view",
      },
      { href: "/sell", label: "Sell", icon: ShoppingBag, permission: "pos.sell" },
      { href: "/sales", label: "Sales history", icon: History, permission: "sales.view_own" },
      { href: "/cash-up", label: "Cash-up", icon: Calculator, permission: "shift.own" },
      { href: "/returns", label: "Returns", icon: RotateCcw, permission: "returns.create" },
      { href: "/customers", label: "Customers", icon: Users, permission: "customers.view" },
    ],
  },
  {
    section: "Stock",
    items: [
      { href: "/products", label: "Products", icon: Package, permission: "products.view" },
      { href: "/stock", label: "Stock", icon: Boxes, permission: "stock.view" },
      { href: "/purchases", label: "Purchases", icon: ClipboardList, permission: "purchases.view" },
      { href: "/suppliers", label: "Suppliers", icon: Truck, permission: "purchases.view" },
    ],
  },
  {
    section: "Money",
    items: [
      { href: "/expenses", label: "Expenses", icon: Receipt, permission: "expenses.manage" },
      { href: "/accounts", label: "Money accounts", icon: Wallet, permission: "accounts.view" },
      { href: "/reports", label: "Reports", icon: BarChart3, permission: "reports.view" },
    ],
  },
  {
    section: "Admin",
    items: [
      { href: "/audit", label: "Audit log", icon: ShieldCheck, permission: "audit.view" },
      { href: "/settings", label: "Settings", icon: Settings, permission: "settings.manage" },
    ],
  },
];

/** Where each role lands after signing in. */
export const HOME: Record<Role, string> = {
  owner: "/dashboard",
  manager: "/dashboard",
  cashier: "/sell",
  storekeeper: "/stock",
};

/** Permission needed for each route prefix (also checked inside the repository). */
export function permissionFor(pathname: string): Permission | null {
  const path = pathname.replace(/\/$/, "") || "/";
  if (path.startsWith("/sales/receipt")) return "sales.view_own";
  for (const { items } of NAV)
    for (const i of items)
      if (path === i.href || path.startsWith(`${i.href}/`)) return i.permission;
  return null;
}
