"use client";

import { Suspense, useId, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, PackageCheck, Plus, Wallet } from "lucide-react";
import type { ID, PurchaseStatus } from "@/lib/types";
import type { CatalogueProduct, PurchaseView, SupplierView } from "@/lib/data/views";
import { formatMoney, parseAmount, toInputValue } from "@/lib/domain/money";
import { dayKey, formatDate, parseDayKey } from "@/lib/domain/time";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import { Pagination, SortTh, useTable } from "@/components/table-tools";
import { VariationPicker } from "@/components/variation-picker";
import { PayDialog } from "@/components/pay-supplier-dialog";
import {
  Button,
  Dialog,
  Empty,
  ErrorNote,
  Field,
  Loading,
  PageHeader,
  Panel,
  PanelTitle,
  Pill,
  Select,
  TableWrap,
  TextInput,
  errorMessage,
  useToast,
} from "@/components/ui";

const STATUS: Record<PurchaseStatus, { label: string; tone: "neutral" | "warn" | "ok" }> = {
  draft: { label: "Ordered · not received", tone: "neutral" },
  partially_received: { label: "Part received", tone: "warn" },
  received: { label: "Received", tone: "ok" },
};

function dayToTimestamp(day: string) {
  if (day === dayKey(new Date())) return new Date().toISOString();
  return new Date(parseDayKey(day).getTime() + 12 * 3_600_000).toISOString();
}

/* ───────── new purchase ───────── */

interface Line {
  key: string;
  variationId: ID;
  qty: string;
  cost: string;
}

function NewPurchase({
  catalogue,
  suppliers,
  purchases,
  productId,
  onDone,
}: {
  catalogue: CatalogueProduct[];
  suppliers: SupplierView[];
  purchases: PurchaseView[];
  productId?: ID;
  onDone: (id?: ID) => void;
}) {
  const { repo, session } = useAuthed();
  const toast = useToast();
  const ids = {
    sup: useId(),
    ref: useId(),
    date: useId(),
    landed: useId(),
    qty: useId(),
    cost: useId(),
  };
  const product = catalogue.find((p) => p.id === productId);
  // Reordering: default to whoever supplied this product last (purchases are newest first).
  const lastSupplier = product
    ? purchases.find((p) =>
        p.items.some((i) => product.variations.some((v) => v.id === i.variationId)),
      )?.supplierId
    : undefined;
  const [supplierId, setSupplierId] = useState(lastSupplier ?? suppliers[0]?.id ?? "");
  const [ref, setRef] = useState("");
  const [day, setDay] = useState(dayKey(new Date()));
  const [landed, setLanded] = useState("0.00");
  const [lines, setLines] = useState<Line[]>(() =>
    // From the dashboard's Reorder button: start with every low or out variation of that product.
    (product?.variations ?? [])
      .filter((v) => v.active && v.status !== "ok")
      .map((v) => ({
        key: v.id,
        variationId: v.id,
        qty: String(Math.max(1, product!.reorderLevel * 3 - v.stock)),
        cost: v.avgCostUsd ? toInputValue(v.avgCostUsd, "USD") : "",
      })),
  );
  const [pick, setPick] = useState<ID | "">("");
  const [qty, setQty] = useState("6");
  const [cost, setCost] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const byId = useMemo(() => {
    const m = new Map<ID, { p: CatalogueProduct; v: CatalogueProduct["variations"][number] }>();
    for (const p of catalogue) for (const v of p.variations) m.set(v.id, { p, v });
    return m;
  }, [catalogue]);

  function addLine() {
    setError(null);
    if (!pick) return setError("Choose the product, size and colour to add.");
    if (lines.some((l) => l.variationId === pick))
      return setError("That size and colour is already on this purchase.");
    setLines((ls) => [...ls, { key: pick, variationId: pick, qty, cost }]);
    setPick("");
    setCost("");
  }

  const parsed = lines.map((l) => ({
    ...l,
    q: Number(l.qty),
    c: parseAmount(l.cost, "USD"),
  }));
  const itemsTotal = parsed.reduce((a, l) => a + (Number.isInteger(l.q) && l.c ? l.q * l.c : 0), 0);
  const landedCents = parseAmount(landed || "0", "USD");

  async function save() {
    setError(null);
    for (const l of parsed) {
      const { p, v } = byId.get(l.variationId)!;
      if (!Number.isInteger(l.q) || l.q <= 0)
        return setError(`Enter a whole quantity for ${p.name} ${v.size} ${v.colour}.`);
      if (!l.c) return setError(`Enter the unit cost in USD for ${p.name} ${v.size} ${v.colour}.`);
    }
    if (landedCents === null) return setError("Additional costs must be an amount like 25.00.");
    setBusy(true);
    try {
      const id = await repo.createPurchase(session, {
        supplierId,
        invoiceRef: ref,
        date: dayToTimestamp(day),
        landedCostUsd: landedCents,
        items: parsed.map((l) => ({
          variationId: l.variationId,
          qtyOrdered: l.q,
          unitCostUsd: l.c!,
        })),
      });
      toast.ok("Purchase saved. Stock changes only when you receive the goods.");
      onDone(id);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel>
        <PanelTitle>Supplier and invoice</PanelTitle>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[1.6fr_1.2fr_1fr_1.2fr]">
          <Field label="Supplier" htmlFor={ids.sup}>
            <Select id={ids.sup} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Invoice or reference" htmlFor={ids.ref}>
            <TextInput id={ids.ref} value={ref} onChange={(e) => setRef(e.target.value)} />
          </Field>
          <Field label="Date" htmlFor={ids.date}>
            <TextInput
              id={ids.date}
              type="date"
              value={day}
              max={dayKey(new Date())}
              onChange={(e) => e.target.value && setDay(e.target.value)}
            />
          </Field>
          <Field
            label="Freight, duty, clearing (USD)"
            htmlFor={ids.landed}
            hint="Spread over the items by value when received."
          >
            <TextInput
              id={ids.landed}
              inputMode="decimal"
              value={landed}
              onChange={(e) => setLanded(e.target.value)}
            />
          </Field>
        </div>
      </Panel>

      <Panel>
        <PanelTitle>Items</PanelTitle>
        <div className="mb-4 flex flex-col gap-3 rounded-xl border border-dashed border-line p-4">
          <VariationPicker
            catalogue={catalogue}
            value={pick}
            onChange={(id) => {
              setPick(id);
              const avg = id ? byId.get(id)?.v.avgCostUsd : null;
              if (avg) setCost(toInputValue(avg, "USD"));
            }}
            initialProductId={productId}
          />
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Quantity" htmlFor={ids.qty} className="w-32">
              <TextInput
                id={ids.qty}
                inputMode="numeric"
                value={qty}
                onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))}
              />
            </Field>
            <Field label="Unit cost (USD)" htmlFor={ids.cost} className="w-40">
              <TextInput
                id={ids.cost}
                inputMode="decimal"
                placeholder="0.00"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
              />
            </Field>
            <Button variant="outline-accent" onClick={addLine}>
              <Plus className="size-4" aria-hidden />
              Add item
            </Button>
          </div>
        </div>
        {lines.length === 0 ? (
          <p className="m-0 text-sm text-muted">No items yet.</p>
        ) : (
          <TableWrap label="Items on this purchase">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col" className="text-right">
                  In stock
                </th>
                <th scope="col">Quantity</th>
                <th scope="col">Unit cost USD</th>
                <th scope="col" className="text-right">
                  Line
                </th>
                <th scope="col">
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {parsed.map((l) => {
                const { p, v } = byId.get(l.variationId)!;
                const label = `${p.name} ${v.size} ${v.colour}`;
                return (
                  <tr key={l.key}>
                    <td>
                      <span className="font-semibold text-fg">{p.name}</span>
                      <span className="block text-xs text-faint">
                        {v.size} · {v.colour} · {v.sku}
                      </span>
                    </td>
                    <td className="text-right tabular-nums">{v.stock}</td>
                    <td>
                      <TextInput
                        aria-label={`Quantity for ${label}`}
                        inputMode="numeric"
                        value={l.qty}
                        className="min-h-11 w-24 text-right"
                        onChange={(e) =>
                          setLines((ls) =>
                            ls.map((x) =>
                              x.key === l.key
                                ? { ...x, qty: e.target.value.replace(/\D/g, "") }
                                : x,
                            ),
                          )
                        }
                      />
                    </td>
                    <td>
                      <TextInput
                        aria-label={`Unit cost for ${label}`}
                        inputMode="decimal"
                        value={l.cost}
                        className="min-h-11 w-28 text-right"
                        onChange={(e) =>
                          setLines((ls) =>
                            ls.map((x) => (x.key === l.key ? { ...x, cost: e.target.value } : x)),
                          )
                        }
                      />
                    </td>
                    <td className="text-right tabular-nums">
                      {l.c && Number.isInteger(l.q) ? formatMoney(l.c * l.q, "USD") : "—"}
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                        className="min-h-11 rounded-md px-2 text-xs text-muted hover:text-bad"
                        aria-label={`Remove ${label}`}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
        <dl className="mt-4 mb-0 ml-auto flex max-w-xs flex-col gap-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Items</dt>
            <dd className="m-0 tabular-nums">{formatMoney(itemsTotal, "USD")}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Additional costs</dt>
            <dd className="m-0 tabular-nums">{formatMoney(landedCents ?? 0, "USD")}</dd>
          </div>
          <div className="flex justify-between border-t border-line-soft pt-1.5 font-semibold">
            <dt>Total if all received</dt>
            <dd className="m-0 tabular-nums">
              {formatMoney(itemsTotal + (landedCents ?? 0), "USD")}
            </dd>
          </div>
        </dl>
      </Panel>
      {error && <ErrorNote error={error} />}
      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="outline" onClick={() => onDone()}>
          Cancel
        </Button>
        <Button variant="gold" size="lg" busy={busy} onClick={save} disabled={lines.length === 0}>
          Save purchase
        </Button>
      </div>
    </div>
  );
}

/* ───────── receive & pay ───────── */

function ReceiveDialog({ purchase, onClose }: { purchase: PurchaseView; onClose: () => void }) {
  const { repo, session } = useAuthed();
  const toast = useToast();
  const [qty, setQty] = useState<Record<ID, string>>(() =>
    Object.fromEntries(purchase.items.map((i) => [i.id, String(i.qtyOrdered - i.qtyReceived)])),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit() {
    setError(null);
    setBusy(true);
    try {
      await repo.receivePurchase(
        session,
        purchase.id,
        purchase.items.map((i) => ({ itemId: i.id, qty: Number(qty[i.id] || "0") })),
      );
      toast.ok("Goods received. Stock and average costs are updated.");
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title={`Receive ${purchase.invoiceRef}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gold" busy={busy} onClick={submit}>
            Receive into stock
          </Button>
        </>
      }
    >
      <p className="mt-0 text-sm text-muted">
        Count what arrived. Anything not received stays open on the purchase.
      </p>
      <TableWrap narrow>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col" className="text-right">
              Still to come
            </th>
            <th scope="col">Received now</th>
          </tr>
        </thead>
        <tbody>
          {purchase.items.map((i) => {
            const left = i.qtyOrdered - i.qtyReceived;
            return (
              <tr key={i.id}>
                <td>
                  <span className="font-semibold text-fg">{i.productName}</span>
                  <span className="block text-xs text-faint">
                    {i.size} · {i.colour}
                  </span>
                </td>
                <td className="text-right tabular-nums">{left}</td>
                <td>
                  <TextInput
                    aria-label={`Received now: ${i.productName} ${i.size} ${i.colour}`}
                    inputMode="numeric"
                    value={qty[i.id] ?? ""}
                    disabled={left === 0}
                    className="min-h-11 w-24 text-right"
                    onChange={(e) =>
                      setQty((q) => ({ ...q, [i.id]: e.target.value.replace(/\D/g, "") }))
                    }
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </TableWrap>
      {error && (
        <div className="mt-3">
          <ErrorNote error={error} />
        </div>
      )}
    </Dialog>
  );
}

/* ───────── detail & list ───────── */

function Detail({
  p,
  supplier,
  onBack,
}: {
  p: PurchaseView;
  supplier?: SupplierView;
  onBack: () => void;
}) {
  const { can } = useAuthed();
  const [dialog, setDialog] = useState<"receive" | "pay" | null>(null);
  const balance = p.payableUsd - p.paidUsd;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden />
          All purchases
        </Button>
        <div className="flex flex-wrap gap-2">
          {p.status !== "received" && can("purchases.receive") && (
            <Button variant="gold" onClick={() => setDialog("receive")}>
              <PackageCheck className="size-4" aria-hidden />
              Receive goods
            </Button>
          )}
          {can("purchases.pay") && supplier && supplier.balanceUsd > 0 && (
            <Button variant="outline-accent" onClick={() => setDialog("pay")}>
              <Wallet className="size-4" aria-hidden />
              Pay supplier
            </Button>
          )}
        </div>
      </div>
      <Panel>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="m-0 text-xl font-semibold">
              {p.supplierName} · {p.invoiceRef}
            </h2>
            <p className="m-0 mt-1 text-sm text-muted">
              {formatDate(p.date)} · entered by {p.createdByName}
            </p>
          </div>
          <Pill tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Pill>
        </div>
        <TableWrap label="Purchase items">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col" className="text-right">
                Ordered
              </th>
              <th scope="col" className="text-right">
                Received
              </th>
              <th scope="col" className="text-right">
                Unit cost
              </th>
              <th scope="col" className="text-right">
                Line
              </th>
            </tr>
          </thead>
          <tbody>
            {p.items.map((i) => (
              <tr key={i.id}>
                <td>
                  <span className="font-semibold text-fg">{i.productName}</span>
                  <span className="block text-xs text-faint">
                    {i.size} · {i.colour} · {i.sku}
                  </span>
                </td>
                <td className="text-right tabular-nums">{i.qtyOrdered}</td>
                <td className="text-right tabular-nums">
                  {i.qtyReceived}
                  {i.qtyReceived < i.qtyOrdered && (
                    <span className="block text-xs text-warn">
                      {i.qtyOrdered - i.qtyReceived} to come
                    </span>
                  )}
                </td>
                <td className="text-right tabular-nums">{formatMoney(i.unitCostUsd, "USD")}</td>
                <td className="text-right tabular-nums">
                  {formatMoney(i.unitCostUsd * i.qtyOrdered, "USD")}
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
        <dl className="mt-4 mb-0 ml-auto flex max-w-sm flex-col gap-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Ordered, with additional costs</dt>
            <dd className="m-0 tabular-nums">{formatMoney(p.orderedValueUsd, "USD")}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Additional costs</dt>
            <dd className="m-0 tabular-nums">{formatMoney(p.landedCostUsd, "USD")}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Owed for goods received</dt>
            <dd className="m-0 tabular-nums">{formatMoney(p.payableUsd, "USD")}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Paid against this purchase</dt>
            <dd className="m-0 tabular-nums">{formatMoney(p.paidUsd, "USD")}</dd>
          </div>
          <div className="flex justify-between border-t border-line-soft pt-1.5 font-semibold">
            <dt>Balance on this purchase</dt>
            <dd className={`m-0 tabular-nums ${balance > 0 ? "text-warn" : ""}`}>
              {formatMoney(balance, "USD")}
            </dd>
          </div>
        </dl>
        <p className="mt-3 mb-0 text-xs text-faint">
          You owe a supplier only for goods received. Additional costs are shared over the units by
          value and added to their average cost.
        </p>
      </Panel>
      {dialog === "receive" && <ReceiveDialog purchase={p} onClose={() => setDialog(null)} />}
      {dialog === "pay" && supplier && (
        <PayDialog
          supplierId={supplier.id}
          supplierName={supplier.name}
          purchaseId={p.id}
          suggested={Math.min(Math.max(balance, 0), supplier.balanceUsd)}
          owed={supplier.balanceUsd}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

function PurchaseList({
  purchases,
  onOpen,
}: {
  purchases: PurchaseView[];
  onOpen: (id: ID) => void;
}) {
  const [filter, setFilter] = useState<"open" | "all">("all");
  const [supplier, setSupplier] = useState("all");
  const supplierNames = useMemo(
    () => [...new Set(purchases.map((p) => p.supplierName))].sort(),
    [purchases],
  );
  const list = useMemo(
    () =>
      purchases.filter(
        (p) =>
          (filter === "all" || p.status !== "received") &&
          (supplier === "all" || p.supplierName === supplier),
      ),
    [purchases, filter, supplier],
  );
  const t = useTable(list, {
    sorters: {
      date: (p) => p.date,
      supplier: (p) => p.supplierName,
      invoice: (p) => p.invoiceRef,
      lines: (p) => p.items.length,
      ordered: (p) => p.orderedValueUsd,
      balance: (p) => p.payableUsd - p.paidUsd,
      status: (p) => STATUS[p.status].label,
    },
    initialSort: { key: "date", dir: "desc" },
    resetKey: `${filter}|${supplier}`,
  });
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-muted">
          Show
          <Select
            value={filter}
            onChange={(e) => setFilter(e.target.value as "open" | "all")}
            className="w-auto"
          >
            <option value="all">All purchases</option>
            <option value="open">Not fully received</option>
          </Select>
        </label>
        <label className="flex items-center gap-2 text-sm text-muted">
          Supplier
          <Select value={supplier} onChange={(e) => setSupplier(e.target.value)} className="w-auto">
            <option value="all">All suppliers</option>
            {supplierNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </label>
      </div>
      {list.length === 0 ? (
        <Empty title="No purchases match">
          Change the filters, or record one with New purchase.
        </Empty>
      ) : (
        <TableWrap label="Purchases">
          <thead>
            <tr>
              <SortTh label="Date" sortKey="date" {...t.th} />
              <SortTh label="Supplier" sortKey="supplier" {...t.th} />
              <SortTh label="Invoice" sortKey="invoice" {...t.th} />
              <SortTh label="Lines" sortKey="lines" align="right" {...t.th} />
              <SortTh label="Ordered" sortKey="ordered" align="right" {...t.th} />
              <SortTh label="Balance" sortKey="balance" align="right" {...t.th} />
              <SortTh label="Status" sortKey="status" {...t.th} />
            </tr>
          </thead>
          <tbody>
            {t.rows.map((p) => (
              <tr key={p.id}>
                <td className="whitespace-nowrap text-muted">{formatDate(p.date)}</td>
                <td className="font-semibold text-fg">{p.supplierName}</td>
                <td>
                  <button
                    type="button"
                    onClick={() => onOpen(p.id)}
                    className="min-h-11 text-left text-accent hover:underline"
                  >
                    {p.invoiceRef}
                  </button>
                </td>
                <td className="text-right tabular-nums">{p.items.length}</td>
                <td className="text-right tabular-nums">{formatMoney(p.orderedValueUsd, "USD")}</td>
                <td className="text-right tabular-nums">
                  {formatMoney(p.payableUsd - p.paidUsd, "USD")}
                </td>
                <td>
                  <Pill tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Pill>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <Pagination pager={t.pager} noun="purchases" />
      <p className="m-0 text-xs text-faint">
        Purchases are recorded in USD. Balance is what is owed for goods received less payments made
        against that purchase.
      </p>
    </>
  );
}

function Purchases() {
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useAuthed();
  const purchases = useQuery((r, s) => r.listPurchases(s), []);
  const suppliers = useQuery((r, s) => r.listSuppliers(s), []);
  const catalogue = useQuery((r, s) => r.listCatalogue(s), []);
  const isNew = params.get("new") === "1" && can("purchases.create");
  const id = params.get("id");
  const go = (q: string) => router.push(`/purchases/${q}`);

  const error = purchases.error ?? suppliers.error ?? catalogue.error;
  if (error) return <ErrorNote error={error} onRetry={purchases.reload} />;
  if (!purchases.data || !suppliers.data || !catalogue.data) return <Loading />;

  const selected = id ? purchases.data.find((p) => p.id === id) : undefined;
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-8">
      <PageHeader
        title={isNew ? "New purchase" : "Purchases"}
        subtitle={
          isNew
            ? "Record what you ordered. Stock goes up only when the goods are received."
            : "Orders from suppliers, what has arrived, and what is still owed."
        }
        actions={
          !isNew &&
          !selected &&
          can("purchases.create") && (
            <Button variant="gold" onClick={() => go("?new=1")}>
              <Plus className="size-4" aria-hidden />
              New purchase
            </Button>
          )
        }
      />
      {isNew ? (
        <NewPurchase
          key={params.toString()}
          catalogue={catalogue.data}
          suppliers={suppliers.data}
          purchases={purchases.data}
          productId={params.get("product") ?? undefined}
          onDone={(newId) => go(newId ? `?id=${newId}` : "")}
        />
      ) : selected ? (
        <Detail
          p={selected}
          supplier={suppliers.data.find((s) => s.id === selected.supplierId)}
          onBack={() => go("")}
        />
      ) : (
        <PurchaseList purchases={purchases.data} onOpen={(pid) => go(`?id=${pid}`)} />
      )}
    </div>
  );
}

export default function PurchasesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Purchases />
    </Suspense>
  );
}
