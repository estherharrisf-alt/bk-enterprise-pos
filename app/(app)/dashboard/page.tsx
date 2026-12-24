"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { AlertTriangle, Box, CreditCard, TrendingUp } from "lucide-react";
import type { Currency } from "@/lib/types";
import type { DashboardMetrics } from "@/lib/domain/metrics";
import { marginPct, pctChange } from "@/lib/domain/metrics";
import { formatCompact, formatMoney } from "@/lib/domain/money";
import { shortReceiptNo } from "@/lib/domain/sale";
import { formatTime, formatShortDay } from "@/lib/domain/time";
import { ROLE_LABEL } from "@/lib/domain/permissions";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import { DateRangeControl, useDateRange, type RangeState } from "@/components/date-range";
import { AreaChart, Donut } from "@/components/charts";
import { Thumb, useCatalogueIndex } from "@/components/product-thumb";
import { ErrorNote, Loading, Panel, Pill, Segmented, TableWrap, cx } from "@/components/ui";

const DAY_MS = 86_400_000;

function periodWords(state: RangeState, days: number) {
  switch (state.preset) {
    case "today":
      return { now: "today", before: "yesterday" };
    case "week":
      return { now: "this week", before: `the ${days} days before` };
    case "month":
      return { now: "this month", before: `the ${days} days before` };
    default:
      return { now: "in this range", before: `the ${days} days before` };
  }
}

function Change({ value, invert }: { value: number | null; invert?: boolean }) {
  if (value === null)
    return (
      <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-muted">
        No earlier data
      </span>
    );
  const good = invert ? value <= 0 : value >= 0;
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold",
        good ? "bg-ok-bg text-ok" : "bg-bad-bg text-bad",
      )}
    >
      <span aria-hidden>{value >= 0 ? "▲" : "▼"}</span>
      <span className="sr-only">{value >= 0 ? "up" : "down"}</span>
      {Math.abs(value).toFixed(1)}%
    </span>
  );
}

function Tile({
  icon,
  warn,
  badge,
  label,
  value,
  note,
}: {
  icon: ReactNode;
  warn?: boolean;
  badge: ReactNode;
  label: string;
  value: ReactNode;
  note: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2.5 rounded-2xl border border-line-soft bg-panel p-[18px]">
      <div className="flex items-start justify-between gap-2">
        <span
          className={cx(
            "grid size-10 place-items-center rounded-[10px]",
            warn ? "bg-warn-bg text-warn" : "bg-gold-tint text-accent",
          )}
          aria-hidden
        >
          {icon}
        </span>
        {badge}
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-xs text-muted">{label}</span>
        <span className="text-[26px] font-bold leading-tight tabular-nums">{value}</span>
        <span className="text-[11px] text-faint">{note}</span>
      </div>
    </div>
  );
}

/** Low/out variations grouped by product and colour, most urgent first. */
function reorderGroups(items: DashboardMetrics["reorder"]) {
  const map = new Map<string, DashboardMetrics["reorder"]>();
  for (const r of items) {
    const key = `${r.productId}|${r.colour}`;
    map.set(key, [...(map.get(key) ?? []), r]);
  }
  return [...map.entries()]
    .map(([key, rs]) => {
      const out = rs.filter((r) => r.status === "out").length;
      const sizes = rs.map((r) => r.size);
      const minLeft = Math.min(...rs.map((r) => r.stock));
      return {
        key,
        productId: rs[0].productId,
        productName: rs[0].productName,
        colour: rs[0].colour,
        reorderLevel: rs[0].reorderLevel,
        skuBase: rs[0].sku.split("-").slice(0, 2).join("-"),
        sizesLabel: `${sizes.length === 1 ? "Size" : "Sizes"} ${sizes.join(", ")}`,
        out,
        minLeft,
        badge:
          out === rs.length
            ? "Out of stock"
            : out > 0
              ? `${out} size${out === 1 ? "" : "s"} out`
              : `${minLeft} left`,
      };
    })
    .sort(
      (a, b) =>
        b.out - a.out || a.minLeft - b.minLeft || a.productName.localeCompare(b.productName),
    );
}

function DailyTable({ m }: { m: DashboardMetrics }) {
  return (
    <TableWrap narrow className="max-h-64 overflow-y-auto">
      <caption className="sr-only">Net sales per day, last 30 days</caption>
      <thead>
        <tr>
          <th scope="col">Day</th>
          <th scope="col" className="text-right">
            Sales
          </th>
          <th scope="col" className="text-right">
            Net sales
          </th>
        </tr>
      </thead>
      <tbody>
        {m.daily.map((p) => (
          <tr key={p.day}>
            <td>{p.label}</td>
            <td className="text-right tabular-nums">{p.transactions}</td>
            <td className="text-right tabular-nums">{formatMoney(p.netSales, m.currency)}</td>
          </tr>
        ))}
      </tbody>
    </TableWrap>
  );
}

export default function DashboardPage() {
  const { user } = useAuthed();
  const dr = useDateRange("month");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [showTable, setShowTable] = useState(false);
  const pics = useCatalogueIndex();
  const q = useQuery(
    (r, s) => r.getDashboardMetrics(s, dr.range, currency),
    [dr.range.from.getTime(), dr.range.to.getTime(), currency],
  );

  const firstName = user.name.split(" ")[0];
  const header = (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-4">
        <Image
          src="/bk-logo-192.jpg"
          alt=""
          width={56}
          height={56}
          className="rounded-full object-cover shadow-[0_0_0_2px_var(--color-gold)]"
        />
        <div className="flex flex-col gap-0.5">
          <h1 className="m-0 text-[26px] font-bold">Overview</h1>
          <span className="text-[13px] text-muted">
            Welcome back, {firstName} · {ROLE_LABEL[user.role]}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <DateRangeControl {...dr} />
        <Segmented
          label="Show amounts in"
          value={currency}
          onChange={setCurrency}
          options={[
            { value: "USD", label: "USD" },
            { value: "LRD", label: "LRD" },
          ]}
        />
      </div>
    </header>
  );

  if (q.error)
    return (
      <div className="mx-auto flex max-w-[1320px] flex-col gap-6 p-4 sm:p-8">
        {header}
        <ErrorNote error={q.error} onRetry={q.reload} />
      </div>
    );
  if (!q.data)
    return (
      <div className="mx-auto flex max-w-[1320px] flex-col gap-6 p-4 sm:p-8">
        {header}
        <Loading label="Adding up the figures…" />
      </div>
    );

  const m = q.data;
  const cur = m.currency;
  const days = Math.round((Date.parse(m.range.to) - Date.parse(m.range.from)) / DAY_MS);
  const words = periodWords(dr.state, days);
  const change = pctChange(m.current.netSales, m.previous.netSales);
  const margin = marginPct(m.current.grossProfit, m.current.netSales);
  const groups = reorderGroups(m.reorder);
  const reorder = groups.slice(0, 5);
  const money = (v: number, c: Currency) => formatMoney(v, c);
  const owedCustomers = m.owedByCustomersLrd;
  const owedSuppliers = m.owedToSuppliersUsd;

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col gap-6 p-4 sm:p-8">
      {header}
      <p className="m-0 -mt-3 text-xs text-faint">
        {cur === "USD"
          ? "Amounts in US dollars. LRD sales are converted at the rate stored on each sale."
          : "Amounts in Liberian dollars. USD sales are converted at the rate stored on each sale."}
      </p>

      <section
        aria-label="Key figures"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 [&>*]:animate-rise [&>*:nth-child(2)]:[animation-delay:60ms] [&>*:nth-child(3)]:[animation-delay:120ms] [&>*:nth-child(4)]:[animation-delay:180ms]"
      >
        <Tile
          icon={<CreditCard className="size-5" />}
          badge={<Change value={change} />}
          label={`Net sales ${words.now}`}
          value={formatCompact(m.current.netSales, cur)}
          note={`vs. ${formatCompact(m.previous.netSales, cur)} ${words.before} · ${m.current.transactions} sales`}
        />
        <Tile
          icon={<TrendingUp className="size-5" />}
          badge={<Change value={pctChange(m.current.grossProfit, m.previous.grossProfit)} />}
          label="Gross profit"
          value={formatCompact(m.current.grossProfit, cur)}
          note={margin === null ? "No sales yet" : `${margin.toFixed(1)}% margin`}
        />
        <Tile
          icon={<Box className="size-5" />}
          badge={
            <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-muted">
              {m.stock.units.toLocaleString("en-US")} units
            </span>
          }
          label="Stock value, at cost"
          value={formatCompact(m.stock.valueAtCost, cur)}
          note={`across ${m.stock.variations} variations`}
        />
        <Tile
          icon={<AlertTriangle className="size-5" />}
          warn
          badge={
            m.stock.low + m.stock.out > 0 ? (
              <Pill tone="warn">Needs review</Pill>
            ) : (
              <Pill tone="ok">All stocked</Pill>
            )
          }
          label="Low & out of stock"
          value={
            <>
              {m.stock.low + m.stock.out}{" "}
              <span className="text-[15px] font-medium text-faint">items</span>
            </>
          }
          note={`${m.stock.out} out of stock · ${m.stock.low} low`}
        />
      </section>

      <section className="flex flex-wrap items-stretch gap-4">
        <Panel className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="m-0 text-base font-semibold">Daily net sales · last 30 days</h2>
            <div className="flex items-center gap-3">
              {change !== null && (
                <span
                  className={cx("text-[13px] font-semibold", change >= 0 ? "text-ok" : "text-bad")}
                >
                  Net {change >= 0 ? "+" : "−"}
                  {Math.abs(change).toFixed(1)}% vs {words.before}
                </span>
              )}
              <button
                type="button"
                aria-pressed={showTable}
                onClick={() => setShowTable((v) => !v)}
                className="min-h-11 rounded-md px-2 text-[13px] text-accent underline-offset-2 hover:underline"
              >
                {showTable ? "Show chart" : "Show as table"}
              </button>
            </div>
          </div>
          {showTable ? (
            <DailyTable m={m} />
          ) : (
            <AreaChart
              currency={cur}
              label={`Daily net sales for the 30 days to ${m.daily[m.daily.length - 1]?.label}. Use the arrow keys to read each day.`}
              points={m.daily.map((p) => ({
                label: p.label,
                value: p.netSales,
                detail: `${p.transactions} sale${p.transactions === 1 ? "" : "s"}`,
              }))}
            />
          )}
        </Panel>
        <Panel className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
          <h2 className="m-0 text-base font-semibold">Sales by category</h2>
          {m.categories.every((c) => c.amount === 0) ? (
            <p className="m-0 text-sm text-muted">No sales {words.now} yet.</p>
          ) : (
            <Donut
              slices={m.categories}
              currency={cur}
              centreLabel={`sales ${words.now}`}
              label={`Sales by category ${words.now}: ${m.categories.map((c) => `${c.label} ${c.pct}%`).join(", ")}`}
            />
          )}
        </Panel>
      </section>

      {m.topSellers.length > 0 && (
        <Panel className="flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="m-0 text-base font-semibold">Best sellers {words.now}</h2>
            <span className="text-xs text-faint">By units sold · sales net of discounts</span>
          </div>
          <ol className="m-0 grid list-none grid-cols-2 gap-3 p-0 lg:grid-cols-4">
            {m.topSellers.map((t, i) => (
              <li
                key={t.productId}
                className="flex items-center gap-3 rounded-xl border border-line-soft bg-panel-2 p-3"
              >
                <div className="relative">
                  <Thumb index={pics} variationId={t.variationId} className="size-16" />
                  <span className="absolute -top-1.5 -left-1.5 grid size-6 place-items-center rounded-full bg-gold text-[11px] font-bold text-ink">
                    {i + 1}
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{t.productName}</div>
                  <div className="text-xs text-muted tabular-nums">
                    {t.units} sold · {money(t.sales, cur)}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </Panel>
      )}

      <section className="flex flex-wrap items-stretch gap-4">
        <Panel className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="m-0 text-base font-semibold">Needs attention · reorder soon</h2>
            <Link
              href="/stock/?status=reorder"
              className="min-h-11 content-center text-[13px] text-accent hover:underline"
            >
              View all {m.reorder.length}
            </Link>
          </div>
          {reorder.length === 0 ? (
            <p className="m-0 text-sm text-muted">Every item is above its reorder level.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col p-0">
              {reorder.map((g) => (
                <li
                  key={g.key}
                  className="flex items-center gap-3.5 border-b border-line-soft py-3 last:border-b-0"
                >
                  <Thumb
                    index={pics}
                    productId={g.productId}
                    colour={g.colour}
                    className="size-12"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">
                      {g.productName} · {g.colour}
                    </div>
                    <div className="text-xs text-faint">
                      {g.skuBase} · {g.sizesLabel} · reorder at {g.reorderLevel}
                    </div>
                  </div>
                  <Pill tone={g.out > 0 ? "bad" : "warn"}>{g.badge}</Pill>
                  <Link
                    href={`/purchases/?new=1&product=${g.productId}`}
                    className="inline-flex min-h-11 items-center rounded-lg border border-accent px-3.5 text-[13px] font-semibold text-accent hover:bg-gold-tint"
                    aria-label={`Reorder ${g.productName} ${g.colour}`}
                  >
                    Reorder
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="m-0 text-base font-semibold">Cash &amp; wallet balances</h2>
            <Link
              href="/accounts/"
              className="min-h-11 content-center text-[13px] text-accent hover:underline"
            >
              Accounts
            </Link>
          </div>
          <dl className="m-0 flex flex-col gap-3">
            {m.accounts.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-3 text-sm">
                <dt className="text-muted">{a.name}</dt>
                <dd className="m-0 font-semibold tabular-nums">{money(a.balance, a.currency)}</dd>
              </div>
            ))}
          </dl>
          <p className="m-0 text-[11px] text-faint">
            Each balance is in its own currency; nothing is converted.
          </p>
          <dl className="m-0 flex flex-col gap-1.5 border-t border-line-soft pt-3 text-[13px]">
            <div className="flex justify-between gap-3">
              <dt>
                <Link
                  href="/customers/"
                  className="inline-flex min-h-11 items-center text-muted hover:text-fg hover:underline"
                >
                  Owed by customers (credit)
                </Link>
              </dt>
              <dd className="m-0 font-semibold text-warn tabular-nums">
                {money(owedCustomers, "LRD")}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>
                <Link
                  href="/suppliers/"
                  className="inline-flex min-h-11 items-center text-muted hover:text-fg hover:underline"
                >
                  Owed to suppliers
                </Link>
              </dt>
              <dd className="m-0 font-semibold text-bad tabular-nums">
                {money(owedSuppliers, "USD")}
              </dd>
            </div>
          </dl>
        </Panel>
      </section>

      <section className="flex flex-wrap items-stretch gap-4">
        <Panel className="flex min-w-0 flex-[999_1_560px] flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="m-0 text-base font-semibold">Recent sales</h2>
            <Link
              href="/sales/"
              className="min-h-11 content-center text-[13px] text-accent hover:underline"
            >
              Open sales history
            </Link>
          </div>
          {m.recentSales.length === 0 ? (
            <p className="m-0 text-sm text-muted">No sales {words.now} yet.</p>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th scope="col">Receipt</th>
                  <th scope="col">Time</th>
                  <th scope="col">Items</th>
                  <th scope="col" className="text-right">
                    Total
                  </th>
                  <th scope="col">Payment</th>
                  <th scope="col">Cashier</th>
                </tr>
              </thead>
              <tbody>
                {m.recentSales.map((s) => (
                  <tr key={s.id}>
                    <td className="whitespace-nowrap font-semibold">
                      <Link
                        href={`/sales/receipt/?id=${s.id}`}
                        className="inline-flex min-h-11 items-center text-fg hover:text-accent hover:underline"
                      >
                        {shortReceiptNo(s.receiptNo)}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap text-muted">
                      {dr.state.preset === "today"
                        ? formatTime(s.timestamp)
                        : `${formatShortDay(s.timestamp)} ${formatTime(s.timestamp)}`}
                    </td>
                    <td>{s.itemsLabel}</td>
                    <td className="text-right font-semibold tabular-nums">
                      {formatMoney(s.total, s.currency)}
                    </td>
                    <td className={cx("text-xs", s.isCredit ? "text-warn" : "text-muted")}>
                      {s.paymentLabel}
                    </td>
                    <td className="whitespace-nowrap text-muted">{s.cashierName}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Panel>
        <Panel className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="m-0 text-base font-semibold">Profit &amp; loss · {words.now}</h2>
            <Link
              href="/reports/?kind=profit"
              className="min-h-11 content-center text-[13px] text-accent hover:underline"
            >
              Report
            </Link>
          </div>
          <dl className="m-0 flex flex-col gap-2 text-sm">
            {(
              [
                ["Sales", m.current.sales],
                ["Returns", -m.current.returns],
                ["Net sales", m.current.netSales, true],
                ["Cost of goods sold", -m.current.cogs],
                ["Gross profit", m.current.grossProfit, true],
                ["Expenses", -m.current.expenses],
              ] as [string, number, boolean?][]
            ).map(([label, v, strong]) => (
              <div
                key={label}
                className={cx("flex justify-between gap-3", strong && "font-semibold")}
              >
                <dt className={strong ? "text-fg" : "text-muted"}>{label}</dt>
                <dd className="m-0 tabular-nums">{money(v, cur)}</dd>
              </div>
            ))}
            <div className="mt-1 flex justify-between gap-3 border-t border-line-soft pt-2.5 text-base font-bold">
              <dt>Net after expenses</dt>
              <dd className={cx("m-0 tabular-nums", m.current.netOperating < 0 && "text-bad")}>
                {money(m.current.netOperating, cur)}
              </dd>
            </div>
          </dl>
          <p className="m-0 text-[11px] text-faint">
            Transfers between accounts and owner capital are not income, so they are left out.
          </p>
        </Panel>
      </section>

      <p className="m-0 text-xs text-faint">
        Demo data — figures, products and balances are examples only.
      </p>
    </div>
  );
}
