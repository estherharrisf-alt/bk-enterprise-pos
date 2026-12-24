"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ViewTransition, useEffect, useState, type ReactNode } from "react";
import { LogOut, Menu, ShieldAlert, X } from "lucide-react";
import { useApp, useQuery } from "@/lib/state/app-state";
import { can } from "@/lib/domain/permissions";
import { ROLE_LABEL } from "@/lib/domain/permissions";
import { formatRate } from "@/lib/domain/money";
import { formatTime } from "@/lib/domain/time";
import { LinkButton, Loading, cx } from "@/components/ui";
import { ThemeToggle } from "@/components/theme-toggle";
import { ResetDemoButton } from "./reset-demo";
import { HOME, NAV, permissionFor } from "./nav";
import { StatusPills } from "./status-pills";

function Brand({ compact }: { compact?: boolean }) {
  return (
    <div className={cx("flex items-center gap-3", compact ? "" : "px-2 pb-5")}>
      <Image
        src="/bk-logo-192.jpg"
        alt="BK's Perfect Fit Collections logo"
        width={compact ? 40 : 44}
        height={compact ? 40 : 44}
        className="rounded-full object-cover shadow-[0_0_0_2px_var(--color-gold)]"
        priority
      />
      <div>
        <div
          className={cx(
            "font-display font-bold whitespace-nowrap text-accent",
            compact ? "text-lg" : "text-[17px]",
            "leading-[1.1]",
          )}
        >
          BK&apos;s Perfect Fit
        </div>
        <div className="text-[11px] uppercase tracking-[0.18em] text-muted">Collections</div>
      </div>
    </div>
  );
}

function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  const { user, signOut } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  if (!user) return null;
  return (
    <nav aria-label="Main" className="flex h-full flex-col px-4 pt-6 pb-4">
      <Brand />
      {/* Only the links scroll on short screens; the logo and the footer stay put. */}
      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1 pb-4 [mask-image:linear-gradient(to_bottom,black_calc(100%-20px),transparent)]">
        {NAV.map(({ section, items }) => {
          const visible = items.filter((i) => can(user.role, i.permission));
          if (visible.length === 0) return null;
          return (
            <div key={section} className="mb-2 flex flex-col gap-1">
              <div className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-faint">
                {section}
              </div>
              {visible.map((i) => {
                const active = pathname === i.href || pathname.startsWith(`${i.href}/`);
                const Icon = i.icon;
                return (
                  <Link
                    key={i.href}
                    href={i.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cx(
                      "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm no-underline transition-colors",
                      active
                        ? "bg-gold font-semibold text-ink hover:text-ink"
                        : "text-fg-2 hover:bg-raised hover:text-fg",
                    )}
                  >
                    <Icon className="size-[18px] shrink-0" aria-hidden />
                    {i.label}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-col gap-2 border-t border-line-soft pt-3">
        <div className="flex items-center gap-3 pl-1">
          <span
            aria-hidden
            className="grid size-9 shrink-0 place-items-center rounded-full bg-gold text-sm font-bold text-ink"
          >
            {user.name.slice(0, 1)}
          </span>
          <div className="min-w-0 flex-1 text-sm leading-tight">
            <span className="sr-only">Signed in as </span>
            <div className="truncate font-semibold text-fg">{user.name}</div>
            <div className="text-xs text-muted">{ROLE_LABEL[user.role]}</div>
          </div>
          <button
            type="button"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => {
              signOut();
              router.replace("/login");
            }}
            className="grid size-11 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-raised hover:text-fg"
          >
            <LogOut className="size-[18px]" aria-hidden />
          </button>
        </div>
        <ResetDemoButton className="-mx-1 justify-start" />
      </div>
    </nav>
  );
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const { settings, user } = useApp();
  const shift = useQuery((repo, s) => repo.getOpenShift(s), []);
  if (!settings || !user) return null;
  return (
    <header className="no-print sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-panel/90 px-4 py-2.5 backdrop-blur-md sm:px-6 [view-transition-name:app-header]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
        <button
          type="button"
          onClick={onMenu}
          aria-label="Open menu"
          className="-ml-2 grid size-11 place-items-center rounded-lg text-fg hover:bg-raised lg:hidden"
        >
          <Menu className="size-5" aria-hidden />
        </button>
        <span className="text-[15px] font-semibold text-fg">{settings.till}</span>
        {can(user.role, "shift.own") && (
          <span>
            {shift.data ? `Shift opened ${formatTime(shift.data.openedAt)}` : "No shift open"}
          </span>
        )}
        <span>Rate: 1 USD = {formatRate(settings.currentRate)} LRD</span>
      </div>
      <div className="flex items-center gap-3">
        <StatusPills />
        <ThemeToggle />
      </div>
    </header>
  );
}

function Forbidden() {
  const { user } = useApp();
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 p-10 text-center">
      <ShieldAlert className="size-10 text-warn" aria-hidden />
      <h1 className="m-0 text-2xl font-bold">Not available for your role</h1>
      <p className="m-0 text-muted">
        {user ? `A ${ROLE_LABEL[user.role].toLowerCase()} cannot open this screen.` : ""} Ask the
        owner if you need access.
      </p>
      {user && (
        <LinkButton href={HOME[user.role]} variant="gold">
          Go to my start screen
        </LinkButton>
      )}
    </div>
  );
}

/** Signed-in layout: sidebar, top bar, route guard. */
export function AppShell({ children }: { children: ReactNode }) {
  const { ready, user } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  if (!ready || !user) {
    return (
      <div className="flex min-h-dvh flex-col">
        <div className="grid flex-1 place-items-center">
          <Loading label={ready ? "Taking you to sign in…" : "Opening the shop…"} />
        </div>
      </div>
    );
  }

  const needed = permissionFor(pathname);
  const allowed = !needed || can(user.role, needed);

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-gold focus:px-4 focus:py-2 focus:text-ink"
      >
        Skip to content
      </a>
      <div className="flex flex-1">
        <aside className="no-print sticky top-0 hidden h-dvh w-[240px] shrink-0 border-r border-line bg-panel text-fg lg:block">
          <SideNav />
        </aside>
        {menuOpen && (
          <div
            className="no-print fixed inset-0 z-40 lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
          >
            <button
              type="button"
              aria-label="Close menu"
              className="absolute inset-0 bg-black/70"
              onClick={() => setMenuOpen(false)}
            />
            <div className="relative h-full w-[260px] border-r border-line bg-panel text-fg shadow-card">
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMenuOpen(false)}
                className="absolute top-3 right-3 grid size-11 place-items-center rounded-lg text-muted hover:bg-raised"
              >
                <X className="size-5" aria-hidden />
              </button>
              <SideNav onNavigate={() => setMenuOpen(false)} />
            </div>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar onMenu={() => setMenuOpen(true)} />
          <main id="main" className="flex-1 animate-fade">
            {/* Each page fades and lifts in; keyed by path so a new page is an enter/exit pair. */}
            <ViewTransition
              key={pathname}
              name="page-content"
              share="page"
              enter="page"
              exit="page"
              default="none"
            >
              <div>{allowed ? children : <Forbidden />}</div>
            </ViewTransition>
          </main>
        </div>
      </div>
    </div>
  );
}
