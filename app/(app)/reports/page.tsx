"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import type { Currency } from "@/lib/types";
import {
  REPORT_GROUPS,
  toCsv,
  type ReportColumn,
  type ReportKind,
  type ReportRow,
  type ReportTable,
} from "@/lib/domain/reports";
import { formatMoney } from "@/lib/domain/money";
import { dayKey, addDays } from "@/lib/domain/time";
import { useQuery } from "@/lib/state/app-state";
import { DateRangeControl, useDateRange } from "@/components/date-range";
import {
  Button,
  Empty,
  ErrorNote,
  Loading,
  PageHeader,
  Segmented,
  TableWrap,
  cx,
} from "@/components/ui";

const ALL = REPORT_GROUPS.flatMap((g) => g.reports);

function cellText(row: ReportRow, c: ReportColumn) {
  const v = row[c.key];
  if (v === undefined || v === "") return "";
  if (c.kind === "money" && typeof v === "number") return formatMoney(v, c.currency ?? "USD");
  if (c.kind === "int" && typeof v === "number") return v.toLocaleString("en-US");
  return String(v);
}

function ReportView({ table }: { table: ReportTable }) {
  if (table.rows.length === 0)
    return <Empty title="Nothing to show for this period">Try a wider date range.</Empty>;
  const align = (c: ReportColumn) => (c.kind === "text" ? "text-left" : "text-right tabular-nums");
  const strong = (r: ReportRow) =>
    table.kind === "profit" &&
    ["Sales", "Net sales", "Gross profit", "Net operating result"].includes(String(r.line));
  return (
    <TableWrap
      label={table.title}
      className="max-h-[70vh] overflow-auto [&_td]:whitespace-nowrap [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-[1] [&_thead_th]:whitespace-nowrap"
    >
      <thead>
        <tr>
          {table.columns.map((c) => (
            <th key={c.key} scope="col" className={align(c)}>
              {c.label}
              {c.kind === "money" && c.label !== c.currency ? ` (${c.currency})` : ""}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((r, i) => (
          <tr key={i} className={cx(strong(r) && "font-semibold text-fg")}>
            {table.columns.map((c) => (
              <td
                key={c.key}
                className={cx(
                  align(c),
                  typeof r[c.key] === "number" && (r[c.key] as number) < 0 && "text-muted",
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
          <tr className="font-semibold text-fg [&_td]:sticky [&_td]:bottom-0 [&_td]:border-t [&_td]:border-line [&_td]:bg-panel-2 [&_td]:px-4 [&_td]:py-3">
            {table.columns.map((c) => (
              <td key={c.key} className={align(c)}>
                {cellText(table.totals!, c)}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </TableWrap>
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
  const q = useQuery(
    (r, s) => r.getReport(s, kind, dr.range, currency),
    [kind, dr.range.from.getTime(), dr.range.to.getTime(), currency],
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
        subtitle="Every report uses the same rules as the dashboard, so the totals match. Download any report as CSV."
      />
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <nav aria-label="Reports" className="flex shrink-0 flex-col gap-4 lg:w-56">
          {REPORT_GROUPS.map((g) => (
            <div key={g.group} className="flex flex-col gap-1">
              <h2 className="m-0 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-faint">
                {g.group}
              </h2>
              <ul className="m-0 flex list-none flex-wrap gap-1 p-0 lg:flex-col">
                {g.reports.map((r) => (
                  <li key={r.kind}>
                    <button
                      type="button"
                      aria-current={r.kind === kind ? "page" : undefined}
                      onClick={() => setKind(r.kind)}
                      className={cx(
                        "min-h-11 w-full rounded-lg px-3 text-left text-sm",
                        r.kind === kind
                          ? "bg-gold font-semibold text-ink"
                          : "text-fg-2 hover:bg-raised",
                      )}
                    >
                      {r.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <section aria-label={meta.label} className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="m-0 text-xl font-semibold">{q.data?.title ?? meta.label}</h2>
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
          {meta.usesRange ? (
            <DateRangeControl {...dr} />
          ) : (
            <p className="m-0 text-sm text-muted">
              This report shows the position right now; it does not use a date range.
            </p>
          )}
          {q.data?.note && <p className="m-0 text-xs text-faint">{q.data.note}</p>}
          {q.error ? (
            <ErrorNote error={q.error} onRetry={q.reload} />
          ) : !q.data ? (
            <Loading />
          ) : (
            <ReportView table={q.data} />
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
