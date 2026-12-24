"use client";

import { Suspense, useId, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Search } from "lucide-react";
import type { ID, PaymentMethod, ReturnCondition, ReturnOutcome } from "@/lib/types";
import type { ReturnView, SaleView } from "@/lib/data/views";
import { METHOD_LABEL, convert, formatMoney, methodCurrency, roundDiv } from "@/lib/domain/money";
import { shortReceiptNo } from "@/lib/domain/sale";
import { addDays, formatDateTime, startOfDay } from "@/lib/domain/time";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import { ScanButton, ScannerDialog, type ScanFeedback } from "@/components/scanner/scanner-dialog";
import { matchCode } from "@/lib/domain/scan";
import { Pagination, SortTh, useTable } from "@/components/table-tools";
import { Thumb, useCatalogueIndex } from "@/components/product-thumb";
import {
  Button,
  Dialog,
  Empty,
  ErrorNote,
  Field,
  LinkButton,
  Loading,
  PageHeader,
  Panel,
  PanelTitle,
  Pill,
  Segmented,
  Select,
  TableWrap,
  TextArea,
  TextInput,
  errorMessage,
  useToast,
} from "@/components/ui";

const OUTCOME_LABEL: Record<ReturnOutcome, string> = {
  refund: "Refund",
  exchange: "Exchange",
  store_credit: "Store credit",
};

const STATUS_TONE = { pending: "warn", approved: "ok", rejected: "bad" } as const;

/* ───────── start a return from a sale ───────── */

function NewReturn({ sale, onDone }: { sale: SaleView; onDone: () => void }) {
  const { repo, session } = useAuthed();
  const toast = useToast();
  const customers = useQuery((r, s) => r.listCustomers(s), []);
  const pics = useCatalogueIndex();
  const ids = { reason: useId(), method: useId(), cust: useId() };
  const [qty, setQty] = useState<Record<ID, number>>({});
  const [reason, setReason] = useState("");
  const [outcome, setOutcome] = useState<ReturnOutcome>("refund");
  const methods = (
    ["cash_usd", "cash_lrd", "orange_money", "mtn_momo", "card"] as PaymentMethod[]
  ).filter((m) => methodCurrency(m, sale.saleCurrency) === sale.saleCurrency);
  const [method, setMethod] = useState<PaymentMethod>(
    sale.saleCurrency === "USD" ? "cash_usd" : "cash_lrd",
  );
  const [customerId, setCustomerId] = useState<ID>(sale.customerId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const value = sale.items.reduce((a, i) => {
    const n = qty[i.id] ?? 0;
    // Same rule as the repository: unit price less this line's share of discount.
    return a + roundDiv((i.unitPrice * i.qty - i.discount) * n, i.qty);
  }, 0);

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      await repo.createReturn(session, {
        saleId: sale.id,
        items: Object.entries(qty).map(([saleItemId, q]) => ({ saleItemId, qty: q })),
        reason,
        outcome,
        refundMethod: outcome === "refund" ? method : undefined,
        customerId: customerId || undefined,
      });
      toast.ok("Return recorded. It waits for inspection before stock or money changes.");
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel>
        <PanelTitle
          action={
            <Link
              href={`/sales/receipt/?id=${sale.id}`}
              className="inline-flex min-h-11 items-center text-[13px] text-accent hover:underline"
            >
              View receipt
            </Link>
          }
        >
          {sale.receiptNo} · {formatDateTime(sale.timestamp)}
        </PanelTitle>
        <p className="mt-0 mb-4 text-sm text-muted">
          Sold by {sale.cashierName}
          {sale.customerName ? ` to ${sale.customerName}` : " to a walk-in customer"} · total{" "}
          {formatMoney(sale.total, sale.saleCurrency)} at 1 USD ={" "}
          {(sale.exchangeRate / 100).toFixed(2)} LRD. Returns are valued in the sale&apos;s currency
          at its price, less any discount.
        </p>
        <TableWrap label="Items on the sale">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col" className="text-right">
                Bought
              </th>
              <th scope="col" className="text-right">
                Already returned
              </th>
              <th scope="col">Return now</th>
            </tr>
          </thead>
          <tbody>
            {sale.items.map((i) => {
              const left = i.qty - i.returnedQty;
              const n = qty[i.id] ?? 0;
              return (
                <tr key={i.id}>
                  <td>
                    <span className="flex items-center gap-3">
                      <Thumb index={pics} variationId={i.variationId} className="size-11" />
                      <span>
                        <span className="font-semibold text-fg">{i.productName}</span>
                        <span className="block text-xs text-faint">
                          {i.size} · {i.colour} · {formatMoney(i.unitPrice, sale.saleCurrency)} each
                        </span>
                      </span>
                    </span>
                  </td>
                  <td className="text-right tabular-nums">{i.qty}</td>
                  <td className="text-right tabular-nums">{i.returnedQty}</td>
                  <td>
                    {left === 0 ? (
                      <span className="text-sm text-faint">Nothing left to return</span>
                    ) : (
                      <div className="flex items-center gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={`One fewer ${i.productName}`}
                          disabled={n === 0}
                          onClick={() => setQty((q) => ({ ...q, [i.id]: n - 1 }))}
                          className="w-11"
                        >
                          −
                        </Button>
                        <span
                          className="w-10 text-center font-semibold tabular-nums"
                          aria-live="polite"
                        >
                          {n}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={`One more ${i.productName}`}
                          disabled={n >= left}
                          onClick={() => setQty((q) => ({ ...q, [i.id]: n + 1 }))}
                          className="w-11"
                        >
                          +
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      </Panel>

      <Panel>
        <PanelTitle>What the customer gets</PanelTitle>
        <div className="flex flex-col gap-4">
          <Segmented
            label="Return outcome"
            value={outcome}
            onChange={setOutcome}
            options={(Object.keys(OUTCOME_LABEL) as ReturnOutcome[]).map((o) => ({
              value: o,
              label: OUTCOME_LABEL[o],
            }))}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            {outcome === "refund" ? (
              <Field
                label={`Refund paid from (${sale.saleCurrency})`}
                htmlFor={ids.method}
                hint="Refunds go back in the currency of the sale."
              >
                <Select
                  id={ids.method}
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                >
                  {methods.map((m) => (
                    <option key={m} value={m}>
                      {METHOD_LABEL[m]}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <Field
                label="Customer holding the credit"
                htmlFor={ids.cust}
                hint={
                  outcome === "exchange"
                    ? "The value is held as credit and used on the new sale."
                    : "Added to the customer's account in LRD at the sale's rate."
                }
              >
                <Select
                  id={ids.cust}
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  disabled={!!sale.customerId}
                >
                  <option value="">Choose a customer…</option>
                  {(customers.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Reason for the return" htmlFor={ids.reason}>
              <TextArea
                id={ids.reason}
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          </div>
          <p className="m-0 text-lg font-semibold" role="status">
            Value of this return: {formatMoney(value, sale.saleCurrency)}
          </p>
          {error && <ErrorNote error={error} />}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="outline" onClick={onDone}>
              Cancel
            </Button>
            <Button variant="gold" size="lg" busy={busy} onClick={submit} disabled={value === 0}>
              Record return for inspection
            </Button>
          </div>
          <p className="m-0 text-xs text-faint">
            Nothing changes yet. A manager inspects the items: sellable items go back into stock,
            damaged ones do not. The refund or credit is made when the return is approved.
          </p>
        </div>
      </Panel>
    </div>
  );
}

function FindSale({ onPick }: { onPick: (id: ID) => void }) {
  const [q, setQ] = useState("");
  const [scanning, setScanning] = useState(false);
  const range = useMemo(() => {
    const today = startOfDay(new Date());
    return { from: addDays(today, -90), to: addDays(today, 1) };
  }, []);
  const sales = useQuery((r, s) => r.listSales(s, { range }), [range]);
  const term = q.trim().toUpperCase();
  const matches = (sales.data ?? [])
    .filter(
      (s) =>
        !term ||
        s.receiptNo.includes(term) ||
        shortReceiptNo(s.receiptNo) === term ||
        (s.customerName ?? "").toUpperCase().includes(term),
    )
    .slice(0, 8);

  function onScan(code: string): ScanFeedback {
    const m = matchCode([], code);
    if (m.kind !== "receipt")
      return {
        tone: "warn",
        message: "That is not a receipt barcode. Scan the barcode at the bottom of the receipt.",
      };
    const sale = (sales.data ?? []).find((x) => x.receiptNo === m.receiptNo);
    if (!sale) return { tone: "bad", message: `No sale ${m.receiptNo} in the last 90 days.` };
    onPick(sale.id);
    return { tone: "ok", message: `Opened ${shortReceiptNo(sale.receiptNo)}.`, done: true };
  }

  return (
    <Panel>
      <PanelTitle>Start a return</PanelTitle>
      <div className="flex max-w-xl gap-2">
        <label className="relative block flex-1">
          <span className="sr-only">Receipt number or customer</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint"
            aria-hidden
          />
          <TextInput
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Receipt number (BK-…) or customer name"
            className="pl-10"
          />
        </label>
        <ScanButton onClick={() => setScanning(true)} label="Scan receipt" />
      </div>
      <ScannerDialog
        open={scanning}
        onClose={() => setScanning(false)}
        onCode={onScan}
        title="Scan the receipt barcode"
        hint="Hold the barcode at the bottom of the receipt inside the frame."
      />
      <p className="mt-2 mb-3 text-xs text-faint">
        Sales from the last 90 days. You can also start from a receipt with “Return items”.
      </p>
      {sales.error ? (
        <ErrorNote error={sales.error} />
      ) : !sales.data ? (
        <Loading />
      ) : matches.length === 0 ? (
        <p className="m-0 text-sm text-muted">No sale matches “{q}”.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {matches.map((s) => (
            <li key={s.id} className="border-b border-line-soft last:border-0">
              <button
                type="button"
                onClick={() => onPick(s.id)}
                className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 rounded-md px-2 py-2 text-left hover:bg-raised"
              >
                <span>
                  <span className="font-semibold">{s.receiptNo}</span>
                  <span className="ml-2 text-sm text-muted">
                    {formatDateTime(s.timestamp)} · {s.customerName ?? "Walk-in"}
                  </span>
                </span>
                <span className="tabular-nums">{formatMoney(s.total, s.saleCurrency)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/* ───────── inspection ───────── */

function DecideDialog({ r, onClose }: { r: ReturnView; onClose: () => void }) {
  const { repo, session } = useAuthed();
  const toast = useToast();
  const ids = { note: useId() };
  const [condition, setCondition] = useState<ReturnCondition>("sellable");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  async function decide(approve: boolean) {
    setError(null);
    setBusy(approve ? "approve" : "reject");
    try {
      await repo.decideReturn(session, r.id, { approve, condition, note });
      toast.ok(
        approve
          ? `${r.returnNo} approved${condition === "sellable" ? " and restocked" : " — not restocked"}.`
          : `${r.returnNo} rejected.`,
      );
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Inspect ${r.returnNo}`}
      footer={
        <>
          <Button variant="danger" busy={busy === "reject"} onClick={() => decide(false)}>
            Reject return
          </Button>
          <Button variant="gold" busy={busy === "approve"} onClick={() => decide(true)}>
            Approve {OUTCOME_LABEL[r.outcome].toLowerCase()}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <ul className="m-0 list-none p-0 text-sm">
          {r.lines.map((l, i) => (
            <li key={i} className="flex justify-between gap-3 py-1">
              <span>
                {l.qty} × {l.productName} · {l.size} · {l.colour}
              </span>
              <span className="tabular-nums">{formatMoney(l.value, r.currency)}</span>
            </li>
          ))}
        </ul>
        <p className="m-0 text-sm text-muted">Customer&apos;s reason: {r.reason}</p>
        <Segmented
          label="Condition of the items"
          value={condition}
          onChange={setCondition}
          options={[
            { value: "sellable", label: "Sellable — restock" },
            { value: "damaged", label: "Damaged — do not restock" },
          ]}
        />
        <Field label="What the inspection found" htmlFor={ids.note}>
          <TextArea id={ids.note} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="m-0 text-sm">
          {r.outcome === "refund"
            ? `Approving pays ${formatMoney(r.value, r.currency)} back from ${METHOD_LABEL[r.refundMethod!]}.`
            : `Approving gives ${r.customerName ?? "the customer"} ${formatMoney(r.value, r.currency)} of credit.`}
        </p>
        {error && <ErrorNote error={error} />}
      </div>
    </Dialog>
  );
}

function ReturnsList() {
  const { can } = useAuthed();
  const returns = useQuery((r, s) => r.listReturns(s), []);
  const [deciding, setDeciding] = useState<ReturnView | null>(null);
  const [status, setStatus] = useState<"all" | ReturnView["status"]>("all");
  const list = useMemo(
    () => (returns.data ?? []).filter((r) => status === "all" || r.status === status),
    [returns.data, status],
  );
  const STATUS_ORDER = { pending: 0, approved: 1, rejected: 2 } as const;
  const t = useTable(list, {
    sorters: {
      // Pending first; the stable sort keeps the newest-first order within a status.
      status: (r) => STATUS_ORDER[r.status],
      when: (r) => r.timestamp,
      sale: (r) => r.receiptNo,
      outcome: (r) => OUTCOME_LABEL[r.outcome],
      value: (r) => convert(r.value, r.currency, "USD", r.exchangeRate),
    },
    initialSort: { key: "status", dir: "asc" },
    resetKey: status,
  });
  if (returns.error) return <ErrorNote error={returns.error} onRetry={returns.reload} />;
  if (!returns.data) return <Loading />;
  return (
    <Panel>
      <PanelTitle
        action={
          <label className="flex items-center gap-2 text-sm font-normal text-muted">
            Show
            <Select
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
              className="w-auto"
            >
              <option value="all">All returns</option>
              <option value="pending">Waiting for inspection</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </Select>
          </label>
        }
      >
        Returns
      </PanelTitle>
      {list.length === 0 ? (
        <Empty title={returns.data.length === 0 ? "No returns yet" : "No returns match"} />
      ) : (
        <TableWrap label="Returns">
          <thead>
            <tr>
              <SortTh label="Return" sortKey="when" {...t.th} />
              <SortTh label="Sale" sortKey="sale" {...t.th} />
              <th scope="col">Items</th>
              <SortTh label="Outcome" sortKey="outcome" {...t.th} />
              <SortTh label="Value" sortKey="value" align="right" {...t.th} />
              <SortTh label="Status" sortKey="status" {...t.th} />
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">
                  <span className="font-semibold text-fg">{r.returnNo}</span>
                  <span className="block text-xs text-faint">{formatDateTime(r.timestamp)}</span>
                </td>
                <td className="whitespace-nowrap">
                  <Link
                    href={`/sales/receipt/?id=${r.saleId}`}
                    className="inline-flex min-h-11 items-center text-accent hover:underline"
                  >
                    {shortReceiptNo(r.receiptNo)}
                  </Link>
                </td>
                <td>
                  {r.lines.map((l) => `${l.qty} × ${l.productName} ${l.size}`).join(", ")}
                  <span className="block text-xs text-faint">{r.reason}</span>
                </td>
                <td className="whitespace-nowrap">
                  {OUTCOME_LABEL[r.outcome]}
                  <span className="block text-xs text-faint">
                    {r.outcome === "refund" ? METHOD_LABEL[r.refundMethod!] : r.customerName}
                  </span>
                </td>
                <td className="text-right tabular-nums">{formatMoney(r.value, r.currency)}</td>
                <td>
                  <Pill tone={STATUS_TONE[r.status]}>
                    {r.status === "pending"
                      ? "Waiting for inspection"
                      : r.status === "approved"
                        ? r.condition === "sellable"
                          ? "Approved · restocked"
                          : "Approved · damaged"
                        : "Rejected"}
                  </Pill>
                  {r.inspectionNote && (
                    <span className="mt-1 block text-xs text-faint">
                      {r.inspectionNote}
                      {r.approvedByName ? ` — ${r.approvedByName}` : ""}
                    </span>
                  )}
                </td>
                <td>
                  {r.status === "pending" && can("returns.approve") && (
                    <Button variant="outline-accent" size="sm" onClick={() => setDeciding(r)}>
                      Inspect
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <div className="mt-3">
        <Pagination pager={t.pager} noun="returns" />
      </div>
      {deciding && <DecideDialog r={deciding} onClose={() => setDeciding(null)} />}
    </Panel>
  );
}

function Returns() {
  const params = useSearchParams();
  const router = useRouter();
  const saleId = params.get("sale");
  const sale = useQuery(
    (r, s) => (saleId ? r.getSale(s, saleId) : Promise.resolve(null)),
    [saleId],
  );
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-8">
      <PageHeader
        title={saleId ? "Return items" : "Returns"}
        subtitle="Items come back against the original receipt, then wait for a manager to inspect them."
        actions={
          saleId && (
            <LinkButton href="/returns/" variant="ghost">
              <ArrowLeft className="size-4" aria-hidden />
              All returns
            </LinkButton>
          )
        }
      />
      {saleId ? (
        sale.error ? (
          <ErrorNote error={sale.error} />
        ) : !sale.data ? (
          <Loading />
        ) : (
          <NewReturn key={saleId} sale={sale.data} onDone={() => router.push("/returns/")} />
        )
      ) : (
        <>
          <FindSale onPick={(id) => router.push(`/returns/?sale=${id}`)} />
          <ReturnsList />
        </>
      )}
    </div>
  );
}

export default function ReturnsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Returns />
    </Suspense>
  );
}
