"use client";

import { Suspense, useId, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import type { ID, MovementType } from "@/lib/types";
import type { AdjustmentInput } from "@/lib/data/ops";
import type { CatalogueProduct } from "@/lib/data/views";
import { formatMoney } from "@/lib/domain/money";
import { formatDateTime } from "@/lib/domain/time";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import { DateRangeControl, useDateRange } from "@/components/date-range";
import { ProductPicture } from "@/components/product-art";
import { VariationPicker } from "@/components/variation-picker";
import { ScanButton, ScannerDialog, type ScanFeedback } from "@/components/scanner/scanner-dialog";
import { matchCode } from "@/lib/domain/scan";
import { Pagination, SortTh, useTable } from "@/components/table-tools";
import {
  Button,
  Empty,
  ErrorNote,
  Field,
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

type Tab = "levels" | "movements" | "adjust";
type StatusFilter = "all" | "reorder" | "out" | "ok";

const MOVEMENT_LABEL: Record<MovementType, string> = {
  opening: "Opening stock",
  purchase: "Received",
  sale: "Sale",
  return: "Customer return",
  supplier_return: "Back to supplier",
  adjustment: "Adjustment",
  correction: "Correction",
};

function Levels({
  catalogue,
  initialStatus,
}: {
  catalogue: CatalogueProduct[];
  initialStatus: StatusFilter;
}) {
  const { can } = useAuthed();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<StatusFilter>(initialStatus);
  const [scanning, setScanning] = useState(false);

  function onScan(code: string): ScanFeedback {
    const m = matchCode(catalogue, code);
    if (m.kind !== "variation")
      return {
        tone: "bad",
        message:
          m.kind === "receipt"
            ? `${m.receiptNo} is a receipt, not an item.`
            : `${m.code} is not in the catalogue.`,
      };
    setStatus("all");
    setQ(m.variation.sku);
    return {
      tone: "ok",
      message: `${m.product.name} · ${m.variation.size} · ${m.variation.colour}: ${m.variation.stock} in stock.`,
      done: true,
    };
  }
  const showCost = can("costs.view");
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return catalogue
      .filter((p) => p.active)
      .flatMap((p) =>
        p.variations
          .filter((v) => v.active)
          .map((v) => ({ p, v, sortKey: `${p.name}|${v.colour}|${v.sku}` })),
      )
      .filter(({ v }) =>
        status === "all" ? true : status === "reorder" ? v.status !== "ok" : v.status === status,
      )
      .filter(
        ({ p, v }) =>
          !term ||
          p.name.toLowerCase().includes(term) ||
          v.sku.toLowerCase().includes(term) ||
          v.colour.toLowerCase().includes(term) ||
          v.barcode.includes(term),
      )
      .sort((a, b) =>
        status === "all" ? a.sortKey.localeCompare(b.sortKey) : a.v.stock - b.v.stock,
      );
  }, [catalogue, q, status]);
  const STATUS_ORDER = { out: 0, low: 1, ok: 2 } as const;
  const t = useTable(filtered, {
    sorters: {
      product: (r) => r.p.name,
      size: (r) => r.v.size,
      colour: (r) => r.v.colour,
      sku: (r) => r.v.sku,
      stock: (r) => r.v.stock,
      reorder: (r) => r.p.reorderLevel,
      cost: (r) => r.v.avgCostUsd,
      status: (r) => STATUS_ORDER[r.v.status],
    },
    resetKey: `${q}|${status}`,
  });
  const units = filtered.reduce((a, r) => a + Math.max(0, r.v.stock), 0);
  const value = filtered.reduce((a, r) => a + Math.max(0, r.v.stock) * (r.v.avgCostUsd ?? 0), 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="relative min-w-[240px] flex-[1_1_320px]">
          <span className="sr-only">Search stock</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint"
            aria-hidden
          />
          <TextInput
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search product, colour, SKU or barcode"
            className="pl-10"
          />
        </label>
        <ScanButton onClick={() => setScanning(true)} label="Scan" />
        <ScannerDialog
          open={scanning}
          onClose={() => setScanning(false)}
          onCode={onScan}
          title="Look up stock by barcode"
        />
        <Segmented
          label="Stock status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All" },
            { value: "reorder", label: "Needs reorder" },
            { value: "out", label: "Out" },
            { value: "ok", label: "OK" },
          ]}
        />
      </div>
      <p className="m-0 text-sm text-muted">
        {filtered.length} variations · {units.toLocaleString("en-US")} units
        {showCost ? ` · ${formatMoney(value, "USD")} at average cost` : ""}
      </p>
      {filtered.length === 0 ? (
        <Empty title="Nothing matches">Try another search or status.</Empty>
      ) : (
        <TableWrap label="Stock levels">
          <thead>
            <tr>
              <SortTh label="Product" sortKey="product" {...t.th} />
              <SortTh label="Size" sortKey="size" {...t.th} />
              <SortTh label="Colour" sortKey="colour" {...t.th} />
              <SortTh label="SKU" sortKey="sku" {...t.th} />
              <SortTh label="In stock" sortKey="stock" align="right" {...t.th} />
              <SortTh label="Reorder at" sortKey="reorder" align="right" {...t.th} />
              {showCost && <SortTh label="Avg cost" sortKey="cost" align="right" {...t.th} />}
              <SortTh label="Status" sortKey="status" {...t.th} />
              <th scope="col">
                <span className="sr-only">History</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {t.rows.map(({ p, v }) => (
              <tr key={v.id}>
                <td className="font-semibold whitespace-nowrap text-fg">
                  <span className="flex items-center gap-3">
                    <ProductPicture
                      product={p}
                      colour={v.colourHex}
                      colourName={v.colour}
                      className="size-10"
                      rounded="rounded-lg"
                    />
                    {p.name}
                  </span>
                </td>
                <td className="whitespace-nowrap">{v.size}</td>
                <td className="whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    <span
                      className="size-3 rounded-full border border-line-strong"
                      style={{ background: v.colourHex }}
                      aria-hidden
                    />
                    {v.colour}
                  </span>
                </td>
                <td className="whitespace-nowrap text-muted">{v.sku}</td>
                <td className="text-right font-semibold tabular-nums">{v.stock}</td>
                <td className="text-right tabular-nums text-muted">{p.reorderLevel}</td>
                {showCost && (
                  <td className="text-right tabular-nums text-muted">
                    {v.avgCostUsd != null ? formatMoney(v.avgCostUsd, "USD") : "—"}
                  </td>
                )}
                <td>
                  {v.status === "out" ? (
                    <Pill tone="bad">Out of stock</Pill>
                  ) : v.status === "low" ? (
                    <Pill tone="warn">Low</Pill>
                  ) : (
                    <Pill tone="ok">OK</Pill>
                  )}
                </td>
                <td>
                  <Link
                    href={`/stock/?tab=movements&variation=${v.id}`}
                    className="inline-flex min-h-11 items-center whitespace-nowrap text-[13px] text-accent hover:underline"
                    aria-label={`History for ${p.name} ${v.size} ${v.colour}`}
                  >
                    History
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <Pagination pager={t.pager} noun="variations" />
    </div>
  );
}

function Movements({
  catalogue,
  initialVariation,
}: {
  catalogue: CatalogueProduct[];
  initialVariation: ID;
}) {
  const dr = useDateRange("month");
  const [variationId, setVariationId] = useState<ID | "">(initialVariation);
  const [type, setType] = useState<MovementType | "all">("all");
  const typeId = useId();
  const movements = useQuery(
    (r, s) => r.listMovements(s, variationId ? { variationId } : { range: dr.range }),
    [variationId, dr.range.from.getTime(), dr.range.to.getTime()],
  );
  const list = useMemo(
    () => (movements.data ?? []).filter((m) => type === "all" || m.type === type),
    [movements.data, type],
  );
  const t = useTable(list, {
    sorters: {
      when: (m) => m.timestamp,
      item: (m) => `${m.productName} ${m.size} ${m.colour}`,
      type: (m) => MOVEMENT_LABEL[m.type],
      change: (m) => m.quantity,
      by: (m) => m.userName,
    },
    initialSort: { key: "when", dir: "desc" },
    resetKey: `${variationId}|${type}|${dr.range.from.getTime()}|${dr.range.to.getTime()}`,
  });
  return (
    <div className="flex flex-col gap-4">
      <Panel>
        <div className="grid gap-4 lg:grid-cols-[1fr_220px]">
          <VariationPicker catalogue={catalogue} value={variationId} onChange={setVariationId} />
          <Field label="Movement type" htmlFor={typeId}>
            <Select
              id={typeId}
              value={type}
              onChange={(e) => setType(e.target.value as MovementType | "all")}
            >
              <option value="all">All types</option>
              {Object.entries(MOVEMENT_LABEL).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {variationId ? (
            <>
              <span className="text-sm text-muted">Full history of one variation.</span>
              <Button variant="ghost" size="sm" onClick={() => setVariationId("")}>
                Show all items by date instead
              </Button>
            </>
          ) : (
            <DateRangeControl {...dr} />
          )}
        </div>
      </Panel>
      {movements.error ? (
        <ErrorNote error={movements.error} onRetry={movements.reload} />
      ) : !movements.data ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty title="No stock movements">Nothing moved in this period.</Empty>
      ) : (
        <TableWrap label="Stock movements">
          <thead>
            <tr>
              <SortTh label="When" sortKey="when" {...t.th} />
              <SortTh label="Item" sortKey="item" {...t.th} />
              <SortTh label="Type" sortKey="type" {...t.th} />
              <th scope="col">Reference</th>
              <SortTh label="Change" sortKey="change" align="right" {...t.th} />
              <th scope="col" className="text-right">
                Before → after
              </th>
              <SortTh label="By" sortKey="by" {...t.th} />
              <th scope="col">Reason</th>
            </tr>
          </thead>
          <tbody>
            {t.rows.map((m) => (
              <tr key={m.id}>
                <td className="whitespace-nowrap text-muted">{formatDateTime(m.timestamp)}</td>
                <td>
                  <span className="font-semibold text-fg">{m.productName}</span>
                  <span className="block text-xs text-faint">
                    {m.size} · {m.colour} · {m.sku}
                  </span>
                </td>
                <td className="whitespace-nowrap">{MOVEMENT_LABEL[m.type]}</td>
                <td className="whitespace-nowrap text-muted">{m.reference}</td>
                <td
                  className={`text-right font-semibold tabular-nums ${m.quantity < 0 ? "text-bad" : "text-ok"}`}
                >
                  {m.quantity > 0 ? `+${m.quantity}` : `−${Math.abs(m.quantity)}`}
                </td>
                <td className="whitespace-nowrap text-right tabular-nums text-muted">
                  {m.previousQty} → {m.resultingQty}
                </td>
                <td className="whitespace-nowrap text-muted">{m.userName}</td>
                <td className="text-muted">{m.reason ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <Pagination pager={t.pager} noun="movements" />
    </div>
  );
}

const REASONS = [
  "Damaged",
  "Lost or stolen",
  "Found in store",
  "Stock count difference",
  "Sample or gift",
  "Faulty — back to supplier",
];

function Adjust({ catalogue }: { catalogue: CatalogueProduct[] }) {
  const { repo, session, user } = useAuthed();
  const toast = useToast();
  const ids = { kind: useId(), qty: useId(), reason: useId(), preset: useId() };
  const [variationId, setVariationId] = useState<ID | "">("");
  const [kind, setKind] = useState<"remove" | "add" | "supplier_return" | "correction">("remove");
  const [qty, setQty] = useState("1");
  const [preset, setPreset] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canCorrect = user.role === "owner" || user.role === "manager";

  const v = catalogue.flatMap((p) => p.variations).find((x) => x.id === variationId);
  const n = Number(qty);
  const signed = kind === "add" ? n : kind === "correction" ? n - (v?.stock ?? 0) : -Math.abs(n);
  const after = v ? v.stock + signed : null;

  async function submit() {
    setError(null);
    if (!variationId) return setError("Choose the product, size and colour.");
    if (!Number.isInteger(n) || n < 0 || (kind !== "correction" && n === 0))
      return setError("Enter a whole number.");
    const text = [preset, reason.trim()].filter(Boolean).join(" — ");
    const input: AdjustmentInput = {
      variationId,
      quantity: signed,
      type:
        kind === "supplier_return"
          ? "supplier_return"
          : kind === "correction"
            ? "correction"
            : "adjustment",
      reason: text,
    };
    if (signed === 0) return setError("That count matches the stock already — nothing to change.");
    setBusy(true);
    try {
      await repo.adjustStock(session, input);
      toast.ok(`Stock updated: ${v?.sku} is now ${after}.`);
      setQty("1");
      setReason("");
      setPreset("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel className="max-w-3xl">
      <PanelTitle>Adjust stock</PanelTitle>
      <div className="flex flex-col gap-4">
        <VariationPicker catalogue={catalogue} value={variationId} onChange={setVariationId} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="What happened" htmlFor={ids.kind}>
            <Select
              id={ids.kind}
              value={kind}
              onChange={(e) => setKind(e.target.value as typeof kind)}
            >
              <option value="remove">Remove from stock (damaged, lost…)</option>
              <option value="add">Add to stock (found…)</option>
              <option value="supplier_return">Send back to supplier</option>
              {canCorrect && <option value="correction">Set to a counted number</option>}
            </Select>
          </Field>
          <Field label={kind === "correction" ? "Counted quantity" : "Quantity"} htmlFor={ids.qty}>
            <TextInput
              id={ids.qty}
              inputMode="numeric"
              value={qty}
              onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <Field label="Reason" htmlFor={ids.preset}>
            <Select id={ids.preset} value={preset} onChange={(e) => setPreset(e.target.value)}>
              <option value="">Choose a reason…</option>
              {REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </Select>
          </Field>
          <Field label="Details" htmlFor={ids.reason} hint="Required if no reason is chosen.">
            <TextArea
              id={ids.reason}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        </div>
        {v && (
          <p className="m-0 rounded-lg bg-raised px-4 py-3 text-sm" role="status">
            {v.sku}: {v.stock} now →{" "}
            <strong className={after !== null && after < 0 ? "text-bad" : "text-fg"}>
              {after}
            </strong>{" "}
            after this change ({signed > 0 ? `+${signed}` : signed}).
          </p>
        )}
        {error && <ErrorNote error={error} />}
        <div className="flex justify-end">
          <Button variant="gold" size="lg" busy={busy} onClick={submit}>
            Save adjustment
          </Button>
        </div>
        <p className="m-0 text-xs text-faint">
          Every adjustment is written to the stock ledger and the audit log with your name.
          {canCorrect ? "" : " Only the owner or a manager can set stock to a counted number."}
        </p>
      </div>
    </Panel>
  );
}

function Stock() {
  const params = useSearchParams();
  // Links within this page change only the query string; start fresh when they do.
  return <StockView key={params.toString()} params={params} />;
}

function StockView({ params }: { params: URLSearchParams }) {
  const { can } = useAuthed();
  const requested = params.get("tab") as Tab | null;
  const status = params.get("status") as StatusFilter | null;
  const variation = params.get("variation") ?? "";
  const [tab, setTab] = useState<Tab>(
    requested === "movements" || requested === "adjust" ? requested : "levels",
  );
  const catalogue = useQuery((r, s) => r.listCatalogue(s), []);
  const tabs: { value: Tab; label: string }[] = [
    { value: "levels", label: "Stock levels" },
    { value: "movements", label: "Movement history" },
    ...(can("stock.adjust") ? [{ value: "adjust" as Tab, label: "Adjust stock" }] : []),
  ];

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-8">
      <PageHeader
        title="Stock"
        subtitle="Stock is worked out from the ledger: every sale, purchase, return and adjustment is a movement."
        actions={<Segmented label="Stock view" value={tab} onChange={setTab} options={tabs} />}
      />
      {catalogue.error ? (
        <ErrorNote error={catalogue.error} onRetry={catalogue.reload} />
      ) : !catalogue.data ? (
        <Loading />
      ) : tab === "levels" ? (
        <Levels
          catalogue={catalogue.data}
          initialStatus={status && ["reorder", "out", "ok"].includes(status) ? status : "all"}
        />
      ) : tab === "movements" ? (
        <Movements catalogue={catalogue.data} initialVariation={variation} />
      ) : (
        <Adjust catalogue={catalogue.data} />
      )}
    </div>
  );
}

export default function StockPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Stock />
    </Suspense>
  );
}
