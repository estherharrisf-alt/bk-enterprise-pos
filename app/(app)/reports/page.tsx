"use client";

import { Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Boxes,
  Building2,
  CalendarDays,
  Download,
  ListOrdered,
  PackageX,
  Receipt,
  Shirt,
  Tags,
  TrendingUp,
  Truck,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Currency } from "@/lib/types";
import {
  REPORT_GROUPS,
  reportInsights,
  toCsv,
  type ReportChart,
  type ReportColumn,
  type ReportHighlight,
  type ReportKind,
  type ReportRow,
  type ReportTable,
} from "@/lib/domain/reports";
import { formatCompact, formatMoney } from "@/lib/domain/money";
import { addDays, dayKey, formatShortDay, parseDayKey } from "@/lib/domain/time";
import { useQuery } from "@/lib/state/app-state";
import { DateRangeControl, useDateRange } from "@/components/date-range";
import { AreaChart } from "@/components/charts";
import { Pagination, SortTh, useTable } from "@/components/table-tools";
import {
  Button,
  Empty,
  ErrorNote,
  Loading,
  PageHeader,
  Panel,
  Segmented,
  Select,
  TableWrap,
  cx,
} from "@/components/ui";

const ALL = REPORT_GROUPS.flatMap((g) => g.reports);

const ICON: Record<ReportKind, LucideIcon> = {
  sales_daily: CalendarDays,
  sales_by_product: Shirt,
  sales_by_category: Tags,
  sales_by_cashier: UserRound,
  sales_by_payment: Wallet,
  stock_current: Boxes,
  stock_low: AlertTriangle,
  stock_movements: ArrowLeftRight,
  stock_adjustments: PackageX,
  purchases: Truck,
  supplier_balances: Building2,
  expenses_by_category: Receipt,
  expenses_list: ListOrdered,
  profit: TrendingUp,
};

const ABOUT: Record<ReportKind, string> = {
  sales_daily: "Sales, discounts and returns for each day in the period.",
  sales_by_product: "Which products sold, with cost of goods and gross profit.",
  sales_by_category: "Sales and profit grouped by category.",
  sales_by_cashier: "What each person sold in the period.",
  sales_by_payment: "How customers paid, each method in its own currency.",
  stock_current: "Every variation on hand now, valued at average cost and at USD price.",
  stock_low: "Variations at or below their reorder level, or out of stock.",
  stock_movements: "Every stock change in the period, from the ledger.",
  stock_adjustments: "Damaged, lost and corrected stock in the period.",
  purchases: "Orders from suppliers, what arrived, and what is owed for it.",
  supplier_balances: "What the shop owes each supplier right now.",
  expenses_by_category: "Operating expenses grouped by category.",
  expenses_list: "Every expense in the period.",
  profit: "Net sales, cost of goods, expenses and the operating result.",
};

function cellText(row: ReportRow, c: ReportColumn) {
  const v = row[c.key];
  if (v === undefined || v === "") return "";
  if (c.kind === "money" && typeof v === "number") return formatMoney(v, c.currency ?? "USD");
  if (c.kind === "int" && typeof v === "number") return v.toLocaleString("en-US");
  return String(v);
}

function highlightText(h: ReportHighlight) {
  if (h.kind === "money") return formatMoney(h.value, h.currency ?? "USD");
  if (h.kind === "pct") return `${h.value.toFixed(1)}%`;
  return h.value.toLocaleString("en-US");
}

/** Ranked horizontal bars: the top entries by value, as plain HTML rows. */
function Bars({ chart, rows }: { chart: ReportChart; rows: ReportRow[] }) {
  const top = rows
    .map((r) => ({
      label: String(r[chart.labelKey] ?? ""),
      value: typeof r[chart.valueKey] === "number" ? (r[chart.valueKey] as number) : 0,
    }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);
  const max = Math.max(1, ...top.map((r) => r.value));
  if (top.length === 0) return <p className="m-0 text-sm text-muted">Nothing to chart yet.</p>;
  return (
    <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
      {top.map((r, i) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3">
          <span className="truncate text-sm text-fg-2" title={r.label}>
            {r.label}
          </span>
          <span className="h-2.5 overflow-hidden rounded-full bg-canvas-2">
            <span
              className="block h-full origin-left animate-[bar-grow_600ms_var(--ease-out-soft)_both] rounded-full bg-[var(--color-chart-line)]"
              style={{ width: `${(r.value / max) * 100}%`, animationDelay: `${i * 40}ms` }}
            />
          </span>
          <span className="text-right text-sm font-semibold whitespace-nowrap text-fg tabular-nums">
            {formatCompact(r.value, chart.currency)}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Highlights({ items }: { items: ReportHighlight[] }) {
  return (
    <section
      aria-label="Headline figures"
      className="grid grid-cols-2 gap-3 lg:grid-cols-4 [&>*]:animate-rise [&>*:nth-child(2)]:[animation-delay:50ms] [&>*:nth-child(3)]:[animation-delay:100ms] [&>*:nth-child(4)]:[animation-delay:150ms]"
    >
      {items.map((h) => (
        <div
          key={h.label}
          className="flex flex-col gap-1 rounded-2xl border border-line-soft bg-panel p-4 shadow-card"
        >
          <span className="text-xs text-muted">{h.label}</span>
          <span
            className={cx(
              "text-xl font-bold tracking-tight tabular-nums sm:text-2xl",
              h.value < 0 ? "text-bad" : "text-fg",
            )}
          >
            {highlightText(h)}
          </span>
        </div>
      ))}
    </section>
  );
}

/** Which edges of a horizontally scrolling element have more content beyond them. */
function useScrollEdges(active: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const scroller = ref.current?.firstElementChild as HTMLElement | null;
    if (!scroller) return;
    const update = () =>
      setEdges({
        left: scroller.scrollLeft > 1,
        right: scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1,
      });
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(scroller);
    // The table inside can widen without the scroller changing size (a page with longer names).
    if (scroller.firstElementChild) ro.observe(scroller.firstElementChild);
    return () => {
      scroller.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [active]);
  return [ref, edges] as const;
}

/* Zebra and hover colours as solid fills, so the pinned first column hides what scrolls beneath it. */
const PINNED_FIRST =
  "[&_tr>*:first-child]:sticky [&_tr>*:first-child]:left-0 [&_tr>*:first-child]:z-[1] [&_tr>*:first-child]:shadow-[1px_0_0_var(--color-line-soft)] [&_tbody_tr>td:first-child]:bg-panel [&_tbody_tr:nth-child(even)>td:first-child]:bg-[color-mix(in_oklab,var(--color-panel-2)_60%,var(--color-panel))] [&_tbody_tr:hover>td:first-child]:bg-[color-mix(in_oklab,var(--color-gold-tint)_60%,var(--color-panel))]";

function ReportTableView({ table, currency }: { table: ReportTable; currency: Currency }) {
  // The profit summary is an ordered statement; every other report can be sorted and paged.
  const sortable = table.kind !== "profit";
  const sorters = useMemo(
    () =>
      Object.fromEntries(
        table.columns.map((c) => [c.key, (r: ReportRow) => r[c.key] as string | number]),
      ),
    [table.columns],
  );
  const t = useTable(table.rows, { sorters, resetKey: table.title });
  const [scrollRef, edges] = useScrollEdges(table.rows.length > 0);
  const sortId = useId();
  const align = (c: ReportColumn) => (c.kind === "text" ? "left" : "right");
  const strong = (r: ReportRow) =>
    table.kind === "profit" &&
    ["Sales", "Net sales", "Gross profit", "Net operating result"].includes(String(r.line));
  // The currency is chosen above the table; name it only on columns kept in another currency.
  const head = (c: ReportColumn) =>
    `${c.label}${c.kind === "money" && c.currency !== currency && c.label !== c.currency ? ` (${c.currency})` : ""}`;
  const negative = (r: ReportRow, c: ReportColumn) =>
    typeof r[c.key] === "number" && (r[c.key] as number) < 0;
  const rows = sortable ? t.rows : table.rows;
  const [first, ...rest] = table.columns;
  // On cards, a second text column (category, SKU, supplier…) reads as a subtitle.
  const sub = rest[0]?.kind === "text" ? rest[0] : undefined;
  const details = sub ? rest.slice(1) : rest;
  // Short reports (the profit statement, expenses by category) fit a phone as a table.
  const cards = table.columns.length > 3;

  if (table.rows.length === 0)
    return <Empty title="Nothing to show for this period">Try a wider date range.</Empty>;

  return (
    <div className="@container flex flex-col gap-3">
      {/* Narrow spaces: one card per row, with sorting as a menu since cards have no headers. */}
      {cards && (
        <div className="flex flex-col gap-3 @2xl:hidden">
          {sortable && (
            <div className="flex items-center gap-2 text-sm text-muted">
              <label htmlFor={sortId} className="shrink-0">
                Sort by
              </label>
              <Select
                id={sortId}
                value={t.sort ? t.sort.key : ""}
                onChange={(e) =>
                  t.setSort(
                    e.target.value ? { key: e.target.value, dir: t.sort?.dir ?? "asc" } : null,
                  )
                }
                className="w-auto min-w-0 flex-1"
              >
                <option value="">Report order</option>
                {table.columns.map((c) => (
                  <option key={c.key} value={c.key}>
                    {head(c)}
                  </option>
                ))}
              </Select>
              <Button
                variant="outline"
                className="w-11 shrink-0 px-0"
                title={t.sort?.dir === "desc" ? "High to low" : "Low to high"}
                disabled={!t.sort}
                aria-label={
                  t.sort?.dir === "desc"
                    ? "Sorted high to low; sort low to high"
                    : "Sorted low to high; sort high to low"
                }
                onClick={() =>
                  t.sort &&
                  t.setSort({ key: t.sort.key, dir: t.sort.dir === "asc" ? "desc" : "asc" })
                }
              >
                {t.sort?.dir === "desc" ? (
                  <ArrowDown className="size-4" aria-hidden />
                ) : (
                  <ArrowUp className="size-4" aria-hidden />
                )}
              </Button>
            </div>
          )}
          <ul aria-label={table.title} className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
            {rows.map((r, i) => (
              <li
                key={i}
                className={cx(
                  "flex flex-col gap-3 rounded-xl border border-line-soft bg-panel p-4 shadow-card",
                  strong(r) && "border-line",
                )}
              >
                <div className="min-w-0">
                  <p
                    className={cx(
                      "m-0 text-[15px] text-fg",
                      strong(r) ? "font-bold" : "font-semibold",
                    )}
                  >
                    {cellText(r, first)}
                  </p>
                  {sub && <p className="m-0 mt-0.5 text-xs text-muted">{cellText(r, sub)}</p>}
                </div>
                {details.length > 0 && (
                  <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-line-soft pt-3">
                    {details.map((c) => (
                      <div key={c.key} className="min-w-0">
                        <dt className="text-xs text-muted">{head(c)}</dt>
                        <dd
                          className={cx(
                            "m-0 text-sm font-semibold break-words tabular-nums",
                            negative(r, c) ? "text-muted" : "text-fg",
                          )}
                        >
                          {cellText(r, c) || "—"}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            ))}
          </ul>
          {table.totals && (
            <div className="rounded-xl border border-line bg-gold-tint p-4">
              <p className="m-0 text-[15px] font-bold text-fg">Total</p>
              <dl className="m-0 mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5">
                {table.columns
                  .filter((c) => c.kind !== "text" && cellText(table.totals!, c))
                  .map((c) => (
                    <div key={c.key} className="min-w-0">
                      <dt className="text-xs text-muted">{head(c)}</dt>
                      <dd className="m-0 text-sm font-bold text-fg tabular-nums">
                        {cellText(table.totals!, c)}
                      </dd>
                    </div>
                  ))}
              </dl>
            </div>
          )}
        </div>
      )}

      {/* Wider spaces: the table. The first column stays put while the rest scrolls sideways. */}
      <div ref={scrollRef} className={cx("relative", cards && "hidden @2xl:block")}>
        <TableWrap
          narrow
          label={table.title}
          className={cx(
            "[&_td]:whitespace-nowrap [&_thead_th]:whitespace-nowrap",
            sortable && PINNED_FIRST,
          )}
        >
          <thead>
            <tr>
              {table.columns.map((c) =>
                sortable ? (
                  <SortTh key={c.key} label={head(c)} sortKey={c.key} align={align(c)} {...t.th} />
                ) : (
                  <th key={c.key} scope="col" className={align(c) === "right" ? "text-right" : ""}>
                    {head(c)}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={cx(strong(r) && "font-semibold text-fg")}>
                {table.columns.map((c) => (
                  <td
                    key={c.key}
                    className={cx(
                      align(c) === "right" && "text-right tabular-nums",
                      negative(r, c) && "text-muted",
                    )}
                  >
                    {cellText(r, c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {table.totals && (
            <tfoot>
              <tr className="font-semibold text-fg [&_td]:border-t-2 [&_td]:border-line [&_td]:bg-panel-2 [&_td]:px-4 [&_td]:py-3">
                {table.columns.map((c) => (
                  <td key={c.key} className={align(c) === "right" ? "text-right tabular-nums" : ""}>
                    {cellText(table.totals!, c)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </TableWrap>
        {/* Fades at the edges that have more columns beyond them. */}
        <div
          aria-hidden
          className={cx(
            "pointer-events-none absolute inset-y-px right-px w-10 rounded-r-xl bg-gradient-to-l from-panel to-transparent transition-opacity",
            edges.right ? "opacity-100" : "opacity-0",
          )}
        />
        {edges.right && (
          <p className="m-0 mt-2 text-right text-xs text-faint">
            Scroll sideways for more columns →
          </p>
        )}
      </div>

      {sortable && <Pagination pager={t.pager} noun="rows" />}
    </div>
  );
}

function ReportPicker({ kind, onPick }: { kind: ReportKind; onPick: (k: ReportKind) => void }) {
  const selectId = useId();
  const group = REPORT_GROUPS.find((g) => g.reports.some((r) => r.kind === kind))!;
  return (
    <>
      {/* Phones: one grouped menu. */}
      <div className="sm:hidden">
        <label htmlFor={selectId} className="mb-1.5 block text-[13px] text-fg-2">
          Report
        </label>
        <Select id={selectId} value={kind} onChange={(e) => onPick(e.target.value as ReportKind)}>
          {REPORT_GROUPS.map((g) => (
            <optgroup key={g.group} label={g.group}>
              {g.reports.map((r) => (
                <option key={r.kind} value={r.kind}>
                  {r.label}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </div>

      {/* Tablets and laptops: group tabs, then that group's reports, so tables keep the full width. */}
      <nav aria-label="Reports" className="hidden flex-col gap-3 sm:flex 2xl:hidden">
        <div className="-mx-1 overflow-x-auto px-1">
          <div className="flex w-max gap-1 rounded-xl border border-line-soft bg-panel p-1 shadow-card">
            {REPORT_GROUPS.map((g) => (
              <button
                key={g.group}
                type="button"
                aria-pressed={g === group}
                onClick={() => g !== group && onPick(g.reports[0].kind)}
                className={cx(
                  "min-h-11 rounded-lg px-4 text-sm whitespace-nowrap transition-colors",
                  g === group ? "bg-fg font-semibold text-canvas" : "text-fg-2 hover:bg-raised",
                )}
              >
                {g.group}
              </button>
            ))}
          </div>
        </div>
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {group.reports.map((r) => {
            const Icon = ICON[r.kind];
            const on = r.kind === kind;
            return (
              <li key={r.kind}>
                <button
                  type="button"
                  aria-current={on ? "page" : undefined}
                  onClick={() => onPick(r.kind)}
                  className={cx(
                    "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm transition-colors",
                    on
                      ? "border-transparent bg-gold font-semibold text-ink"
                      : "border-line bg-panel text-fg-2 hover:border-line-strong",
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  {r.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Very wide screens: a grouped list beside the report that stays in view. */}
      <nav
        aria-label="All reports"
        className="hidden shrink-0 2xl:sticky 2xl:top-24 2xl:block 2xl:w-60 2xl:self-start"
      >
        <div className="flex flex-col gap-4 rounded-2xl border border-line-soft bg-panel p-3 shadow-card">
          {REPORT_GROUPS.map((g) => (
            <div key={g.group} className="flex flex-col gap-0.5">
              <h2 className="m-0 px-3 pt-1 pb-1.5 text-[10px] font-semibold tracking-[0.16em] text-faint uppercase">
                {g.group}
              </h2>
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {g.reports.map((r) => {
                  const Icon = ICON[r.kind];
                  const on = r.kind === kind;
                  return (
                    <li key={r.kind}>
                      <button
                        type="button"
                        aria-current={on ? "page" : undefined}
                        onClick={() => onPick(r.kind)}
                        className={cx(
                          "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors",
                          on ? "bg-gold font-semibold text-ink" : "text-fg-2 hover:bg-raised",
                        )}
                      >
                        <Icon className="size-4 shrink-0" aria-hidden />
                        {r.label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </nav>
    </>
  );
}

function Reports() {
  const params = useSearchParams();
  const requested = params.get("kind") as ReportKind | null;
  const [kind, setKind] = useState<ReportKind>(
    ALL.some((r) => r.kind === requested) ? requested! : "sales_daily",
  );
  const [currency, setCurrency] = useState<Currency>("USD");
  const dr = useDateRange("month");
  const meta = ALL.find((r) => r.kind === kind)!;
  const Icon = ICON[kind];
  const q = useQuery(
    (r, s) => r.getReport(s, kind, dr.range, currency),
    [kind, dr.range.from.getTime(), dr.range.to.getTime(), currency],
  );
  const insights = useMemo(() => (q.data ? reportInsights(q.data) : null), [q.data]);
  const trend = useMemo(
    () =>
      q.data && insights?.chart?.type === "trend"
        ? q.data.rows.map((r) => ({
            label: formatShortDay(parseDayKey(String(r[insights.chart!.labelKey])).toISOString()),
            value: Number(r[insights.chart!.valueKey]) || 0,
          }))
        : [],
    [q.data, insights],
  );

  function download() {
    if (!q.data) return;
    const blob = new Blob([toCsv(q.data)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const span = meta.usesRange
      ? `${dayKey(dr.range.from)}_${dayKey(addDays(dr.range.to, -1))}`
      : dayKey(new Date());
    a.href = url;
    a.download = `bk-${kind.replace(/_/g, "-")}-${span}-${currency.toLowerCase()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-8">
      <PageHeader
        title="Reports"
        subtitle="Every report uses the same rules as the dashboard, so the totals match."
      />
      <div className="flex flex-col gap-6 2xl:flex-row 2xl:items-start">
        <ReportPicker kind={kind} onPick={setKind} />

        <section aria-label="Selected report" className="flex min-w-0 flex-1 flex-col gap-5">
          <Panel className="flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3">
                <span
                  aria-hidden
                  className="grid size-11 shrink-0 place-items-center rounded-xl bg-gold-tint text-accent"
                >
                  <Icon className="size-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="m-0 text-xl font-semibold">{q.data?.title ?? meta.label}</h2>
                  <p className="m-0 mt-0.5 text-sm text-muted">{ABOUT[kind]}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <Segmented
                  label="Report currency"
                  value={currency}
                  onChange={setCurrency}
                  options={[
                    { value: "USD", label: "USD" },
                    { value: "LRD", label: "LRD" },
                  ]}
                />
                <Button variant="outline-accent" onClick={download} disabled={!q.data}>
                  <Download className="size-4" aria-hidden />
                  Download CSV
                </Button>
              </div>
            </div>
            <div className="border-t border-line-soft pt-4">
              {meta.usesRange ? (
                <DateRangeControl {...dr} />
              ) : (
                <p className="m-0 text-sm text-muted">
                  This report shows the position right now; it does not use a date range.
                </p>
              )}
            </div>
          </Panel>

          {q.error ? (
            <ErrorNote error={q.error} onRetry={q.reload} />
          ) : !q.data || !insights ? (
            <Loading />
          ) : (
            <div key={`${kind}-${currency}`} className="flex flex-col gap-5">
              <Highlights items={insights.highlights} />
              {insights.chart && q.data.rows.length > 0 && (
                <Panel>
                  <h3 className="m-0 mb-4 text-base font-semibold">{insights.chart.title}</h3>
                  {insights.chart.type === "trend" ? (
                    <AreaChart
                      points={trend}
                      currency={insights.chart.currency}
                      label={insights.chart.title}
                    />
                  ) : (
                    <Bars chart={insights.chart} rows={q.data.rows} />
                  )}
                </Panel>
              )}
              {q.data.note && <p className="m-0 text-xs text-faint">{q.data.note}</p>}
              <ReportTableView table={q.data} currency={currency} />
            </div>
          )}
          <p className="m-0 text-xs text-faint">
            Need the totals at a glance? See the{" "}
            <Link href="/dashboard/" className="text-accent underline underline-offset-2">
              overview
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}

export default function ReportsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Reports />
    </Suspense>
  );
}
