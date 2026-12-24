"use client";

import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { CashUpChannel, Currency } from "@/lib/types";
import type { ShiftSummary } from "@/lib/data/views";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import { Pagination, SortTh, useTable } from "@/components/table-tools";
import { CASHUP_CHANNELS, LRD_DENOMINATIONS, countStatus, notesTotal } from "@/lib/domain/cashup";
import { formatMoney, formatPlain, parseAmount, toInputValue } from "@/lib/domain/money";
import { formatLongDate, formatTime, formatDateTime } from "@/lib/domain/time";
import { OpenShiftPanel } from "@/components/pos/open-shift";
import {
  Button,
  Empty,
  ErrorNote,
  Loading,
  PageHeader,
  Panel,
  PanelTitle,
  Pill,
  Select,
  TableWrap,
  TextArea,
  cx,
  errorMessage,
  useToast,
} from "@/components/ui";

type Counted = Partial<Record<CashUpChannel, string>>;

function Tile({
  label,
  value,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  tone?: "warn" | "ok";
}) {
  return (
    <div
      className={cx(
        "flex flex-col gap-0.5 rounded-xl border px-4.5 py-3.5",
        tone === "warn"
          ? "border-warn bg-warn-bg"
          : tone === "ok"
            ? "border-ok/50 bg-ok-bg"
            : "border-line",
      )}
    >
      <span
        className={cx(
          "text-xs",
          tone === "warn" ? "text-warn-soft" : tone === "ok" ? "text-ok" : "text-muted",
        )}
      >
        {label}
      </span>
      <span className={cx("text-[22px] font-bold", tone === "warn" && "text-warn")}>{value}</span>
    </div>
  );
}

function CashUpForm({ summary }: { summary: ShiftSummary }) {
  const { repo, session, settings } = useAuthed();
  const toast = useToast();
  const { shift, expected } = summary;
  const saved = new Map((shift.counts ?? []).map((c) => [c.channel, c]));
  const [counted, setCounted] = useState<Counted>(() => {
    const init: Counted = {};
    for (const { channel, currency } of CASHUP_CHANNELS) {
      const c = saved.get(channel);
      if (c && channel !== "cash_lrd") init[channel] = toInputValue(c.counted, currency);
    }
    return init;
  });
  const [notes, setNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(shift.lrdNotes ?? {}).map(([k, v]) => [k, String(v)])),
  );
  const [note, setNote] = useState(shift.note ?? "");
  const [busy, setBusy] = useState<"save" | "close" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const noteCounts = Object.fromEntries(
    LRD_DENOMINATIONS.map((d) => [
      String(d),
      Math.max(0, Math.floor(Number(notes[String(d)] || 0))),
    ]),
  );
  const notesEntered = Object.values(notes).some((v) => v !== "");
  const lrdCounted = notesTotal(noteCounts);

  const rows = CASHUP_CHANNELS.map((ch) => {
    const value =
      ch.channel === "cash_lrd"
        ? notesEntered
          ? lrdCounted
          : null
        : counted[ch.channel]
          ? parseAmount(counted[ch.channel]!, ch.currency)
          : null;
    const exp = expected[ch.channel];
    return {
      ...ch,
      expected: exp,
      counted: value,
      difference: value === null ? null : value - exp,
    };
  });
  const allCounted = rows.every((r) => r.counted !== null);
  const diffs = rows.filter((r) => r.difference);
  const needsNote = diffs.length > 0;
  const diffByCurrency = (cur: Currency) =>
    rows.filter((r) => r.currency === cur).reduce((a, r) => a + (r.difference ?? 0), 0);

  function countedPayload() {
    const out: Partial<Record<CashUpChannel, number>> = {};
    for (const r of rows) if (r.counted !== null) out[r.channel] = r.counted;
    return out;
  }

  async function save(close: boolean) {
    setError(null);
    if (close && !allCounted) return setError("Count every channel before closing the shift.");
    if (close && needsNote && !note.trim())
      return setError("Give the reason for the difference before closing.");
    setBusy(close ? "close" : "save");
    try {
      const input = { counted: countedPayload(), lrdNotes: noteCounts, note };
      if (close) {
        await repo.closeShift(session, shift.id, input);
        toast.ok(
          needsNote
            ? "Shift closed with your note. Drawer balances now match the count."
            : "Shift closed — every channel balanced.",
        );
      } else {
        await repo.saveShiftCount(session, shift.id, input);
        toast.ok("Count saved. The shift is still open.");
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const totalDiffLabel = (["USD", "LRD"] as const)
    .map((c) => ({ c, d: diffByCurrency(c) }))
    .filter((x) => x.d !== 0)
    .map((x) => formatMoney(x.d, x.c, { sign: true }))
    .join(" · ");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`BK's Perfect Fit · ${shift.till}`}
        title="End-of-day cash-up"
        subtitle={`${formatLongDate(shift.openedAt)} · Shift ${formatTime(shift.openedAt)}–now · Cashier ${shift.userName}`}
        actions={
          <>
            <Tile label="Sales" value={summary.salesCount} />
            <Tile
              label="Credit sales (not in drawer)"
              value={
                summary.creditUsd || summary.creditLrd
                  ? [
                      summary.creditLrd ? formatMoney(summary.creditLrd, "LRD") : null,
                      summary.creditUsd ? formatMoney(summary.creditUsd, "USD") : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : "None"
              }
            />
            <Tile
              label="Total difference"
              value={allCounted ? totalDiffLabel || "Balanced" : "Counting…"}
              tone={allCounted ? (totalDiffLabel ? "warn" : "ok") : undefined}
            />
          </>
        }
      />

      <div className="flex flex-wrap items-start gap-6">
        <section aria-label="Counted versus expected" className="min-w-0 flex-[999_1_640px]">
          <div
            data-theme="light"
            className="on-paper overflow-x-auto rounded-xl bg-paper text-ink-2"
          >
            <table className="w-full min-w-[620px] text-[15px] [&_td]:border-b [&_td]:border-paper-line [&_td]:px-4 [&_td]:py-3.5 [&_th]:border-b [&_th]:border-paper-line [&_th]:px-4 [&_th]:py-3.5 [&_th]:text-left [&_tbody_tr:last-child_td]:border-0 [&_tbody_tr:last-child_th]:border-0">
              <thead>
                <tr className="bg-paper-2 text-xs tracking-[0.06em] text-ink-muted uppercase">
                  <th scope="col" className="w-[28%]">
                    Channel
                  </th>
                  <th scope="col" className="w-[18%] !text-right">
                    Expected
                  </th>
                  <th scope="col" className="w-[20%] !text-right">
                    Counted
                  </th>
                  <th scope="col" className="w-[14%] !text-right">
                    Difference
                  </th>
                  <th scope="col" className="w-[20%]">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const status = r.difference === null ? null : countStatus(r.difference);
                  const warnRow = status === "short" || status === "over";
                  return (
                    <tr key={r.channel} className={warnRow ? "bg-warn-paper" : undefined}>
                      <th scope="row" className="font-semibold">
                        {r.label}
                        <div className="text-xs font-normal text-ink-muted">
                          {r.channel === "cash_usd"
                            ? `Incl. ${formatMoney(shift.openingFloatUsd, "USD")} opening float`
                            : r.channel === "cash_lrd"
                              ? `Incl. ${formatMoney(shift.openingFloatLrd, "LRD")} opening float`
                              : r.source}
                        </div>
                      </th>
                      <td className="text-right">{formatMoney(r.expected, r.currency)}</td>
                      <td className="text-right font-semibold">
                        {r.channel === "cash_lrd" ? (
                          <span title="From the note count">
                            {r.counted === null ? (
                              <span className="text-sm font-normal text-ink-muted">
                                Use note count →
                              </span>
                            ) : (
                              formatMoney(r.counted, "LRD")
                            )}
                          </span>
                        ) : (
                          <input
                            aria-label={`${r.label} counted (${r.currency})`}
                            inputMode={r.currency === "USD" ? "decimal" : "numeric"}
                            value={counted[r.channel] ?? ""}
                            placeholder={r.currency === "USD" ? "0.00" : "0"}
                            onChange={(e) =>
                              setCounted((c) => ({ ...c, [r.channel]: e.target.value }))
                            }
                            className="h-11 w-32 rounded-lg border border-paper-border bg-paper px-3 text-right font-semibold outline-none focus:border-ink-2"
                          />
                        )}
                      </td>
                      <td className={cx("text-right", warnRow && "font-bold text-warn-strong")}>
                        {r.difference === null
                          ? "—"
                          : formatMoney(r.difference, r.currency, { sign: true })}
                      </td>
                      <td>
                        {status === null ? (
                          <span className="text-xs text-ink-muted">Not counted</span>
                        ) : status === "balanced" ? (
                          <Pill paper tone="ok">
                            Balanced
                          </Pill>
                        ) : (
                          <Pill paper tone="warn">
                            {status === "short" ? "Short" : "Over"} · note needed
                          </Pill>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 mb-0 text-xs text-faint">
            Each currency is counted separately; nothing is converted. Credit sales are owed by
            customers, so they are not expected in any drawer.
          </p>
        </section>

        <section
          aria-label="LRD note count"
          className="flex max-w-[420px] flex-[1_1_340px] flex-col gap-3 rounded-xl border border-line bg-panel p-5"
        >
          <h2 className="m-0 text-base font-semibold">Count LRD notes</h2>
          <div className="grid grid-cols-3 items-center gap-x-3 gap-y-2 text-sm">
            <span className="text-xs text-muted">Note</span>
            <span className="text-xs text-muted">Count</span>
            <span className="text-right text-xs text-muted">Amount</span>
            {LRD_DENOMINATIONS.map((d) => (
              <NoteRow
                key={d}
                d={d}
                value={notes[String(d)] ?? ""}
                onChange={(v) => setNotes((n) => ({ ...n, [String(d)]: v }))}
              />
            ))}
          </div>
          <div className="flex justify-between border-t border-line-strong pt-3 font-bold">
            <span>Counted LRD</span>
            <span className="text-accent">{formatMoney(lrdCounted, "LRD")}</span>
          </div>
        </section>
      </div>

      <div className="flex flex-wrap items-end gap-6">
        <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-1.5">
          <label htmlFor="cashup-note" className="text-[13px] text-fg-2">
            Reason for difference{" "}
            {needsNote ? "(required)" : "(only if something does not balance)"}
          </label>
          <TextArea
            id="cashup-note"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={needsNote ? "border-warn" : undefined}
            placeholder={
              needsNote
                ? "e.g. Gave L$500 too much change on sale BK-0042; customer to return it tomorrow."
                : ""
            }
          />
        </div>
        <div className="flex flex-[1_1_320px] flex-wrap justify-end gap-3">
          <Button size="lg" onClick={() => save(false)} busy={busy === "save"} disabled={!!busy}>
            Save count
          </Button>
          <Button
            size="lg"
            variant="gold"
            onClick={() => save(true)}
            busy={busy === "close"}
            disabled={!!busy}
          >
            Close shift &amp; send to manager
          </Button>
        </div>
      </div>
      {error && <ErrorNote error={error} />}
      <p className="m-0 text-xs text-faint">
        {settings.till} · amounts are from this browser&apos;s demo data.
      </p>
    </div>
  );
}

function NoteRow({
  d,
  value,
  onChange,
}: {
  d: number;
  value: string;
  onChange: (v: string) => void;
}) {
  const n = Math.max(0, Math.floor(Number(value || 0)));
  return (
    <>
      <span>{formatMoney(d, "LRD")}</span>
      <input
        aria-label={`L$${d} notes`}
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        className="h-11 w-full rounded-lg border border-line-strong bg-canvas px-3 text-fg outline-none focus:border-accent"
      />
      <span className="text-right">{formatPlain(d * n, "LRD")}</span>
    </>
  );
}

function ShiftHistory() {
  const { can } = useAuthed();
  const shifts = useQuery((r, s) => r.listShifts(s), []);
  const [result, setResult] = useState<"all" | "open" | "balanced" | "short">("all");
  const list = useMemo(
    () =>
      (shifts.data ?? []).filter((s) => {
        if (result === "all") return true;
        if (result === "open") return s.status === "open";
        const off = (s.counts ?? []).some((c) => c.difference !== 0);
        return s.status !== "open" && (result === "short" ? off : !off);
      }),
    [shifts.data, result],
  );
  const t = useTable(list, {
    sorters: {
      opened: (s) => s.openedAt,
      cashier: (s) => s.userName,
      sales: (s) => s.salesCount,
    },
    initialSort: { key: "opened", dir: "desc" },
    pageSize: 25,
    resetKey: result,
  });
  if (shifts.loading) return <Loading />;
  if (shifts.error) return <ErrorNote error={shifts.error} />;
  return (
    <Panel>
      <PanelTitle
        action={
          <label className="flex items-center gap-2 text-sm font-normal text-muted">
            Show
            <Select
              value={result}
              onChange={(e) => setResult(e.target.value as typeof result)}
              className="w-auto"
            >
              <option value="all">All shifts</option>
              <option value="open">Still open</option>
              <option value="balanced">Balanced</option>
              <option value="short">Over or short</option>
            </Select>
          </label>
        }
      >
        {can("shift.review_all") ? "Shifts · all tills" : "Your shifts"}
      </PanelTitle>
      {list.length === 0 ? (
        <Empty title="No shifts yet" />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <SortTh label="Opened" sortKey="opened" {...t.th} />
              <th scope="col">Closed</th>
              <SortTh label="Cashier" sortKey="cashier" {...t.th} />
              <SortTh label="Sales" sortKey="sales" align="right" {...t.th} />
              <th scope="col">Result</th>
              <th scope="col">Note</th>
            </tr>
          </thead>
          <tbody>
            {t.rows.map((s) => {
              const diffs = (s.counts ?? []).filter((c) => c.difference !== 0);
              return (
                <tr key={s.id}>
                  <td className="whitespace-nowrap">{formatDateTime(s.openedAt)}</td>
                  <td className="whitespace-nowrap text-muted">
                    {s.closedAt ? formatTime(s.closedAt) : "—"}
                  </td>
                  <td>{s.userName}</td>
                  <td className="text-right">{s.salesCount}</td>
                  <td>
                    {s.status === "open" ? (
                      can("shift.review_all") ? (
                        <Link
                          href={`/cash-up/?shift=${s.id}`}
                          className="inline-flex min-h-11 items-center text-sm font-semibold"
                        >
                          Open · count it
                        </Link>
                      ) : (
                        <Pill tone="gold">Open</Pill>
                      )
                    ) : diffs.length ? (
                      <Pill tone="warn">
                        {diffs
                          .map((c) => formatMoney(c.difference, c.currency, { sign: true }))
                          .join(" · ")}
                      </Pill>
                    ) : (
                      <Pill tone="ok">Balanced</Pill>
                    )}
                  </td>
                  <td className="max-w-[320px] text-xs text-muted">{s.note ?? ""}</td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}
      <div className="mt-3">
        <Pagination pager={t.pager} noun="shifts" />
      </div>
    </Panel>
  );
}

function CashUp() {
  const params = useSearchParams();
  const requested = params.get("shift");
  const mine = useQuery((r, s) => r.getOpenShift(s), []);
  const shiftId = requested ?? mine.data?.id ?? null;
  const summary = useQuery(
    (r, s) => (shiftId ? r.getShiftSummary(s, shiftId) : Promise.resolve(null)),
    [shiftId],
  );
  const ready = !mine.loading && !summary.loading;
  const content = useMemo(() => {
    if (!ready) return <Loading />;
    if (mine.error) return <ErrorNote error={mine.error} />;
    if (summary.error) return <ErrorNote error={summary.error} />;
    if (summary.data && summary.data.shift.status === "open")
      return <CashUpForm key={summary.data.shift.id} summary={summary.data} />;
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Cash-up"
          subtitle="You have no open shift. Open one to start selling; close it here at the end of the day."
        />
        <OpenShiftPanel />
      </div>
    );
  }, [ready, mine.error, summary.error, summary.data]);

  return (
    <div className="flex flex-col gap-8 p-4 sm:p-8">
      {content}
      <ShiftHistory />
    </div>
  );
}

export default function CashUpPage() {
  return (
    <Suspense fallback={<Loading />}>
      <CashUp />
    </Suspense>
  );
}
