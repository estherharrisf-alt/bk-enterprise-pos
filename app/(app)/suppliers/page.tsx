"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import type { SupplierView } from "@/lib/data/views";
import { formatMoney } from "@/lib/domain/money";
import { formatDateTime } from "@/lib/domain/time";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import { Pagination, SortTh, useTable } from "@/components/table-tools";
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
  Select,
  TableWrap,
  TextInput,
  errorMessage,
  useToast,
} from "@/components/ui";

function SupplierDialog({ supplier, onClose }: { supplier?: SupplierView; onClose: () => void }) {
  const { repo, session } = useAuthed();
  const toast = useToast();
  const ids = { name: useId(), contact: useId(), phone: useId() };
  const [name, setName] = useState(supplier?.name ?? "");
  const [contactName, setContact] = useState(supplier?.contactName ?? "");
  const [phone, setPhone] = useState(supplier?.phone ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await repo.saveSupplier(session, { id: supplier?.id, name, contactName, phone });
      toast.ok(supplier ? "Supplier updated." : `${name} added.`);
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
      onClose={onClose}
      title={supplier ? `Edit ${supplier.name}` : "New supplier"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gold" busy={busy} onClick={save}>
            Save supplier
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Business name" htmlFor={ids.name}>
          <TextInput id={ids.name} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Contact person" htmlFor={ids.contact}>
          <TextInput
            id={ids.contact}
            value={contactName}
            onChange={(e) => setContact(e.target.value)}
          />
        </Field>
        <Field label="Phone" htmlFor={ids.phone}>
          <TextInput
            id={ids.phone}
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
        {error && <ErrorNote error={error} />}
      </div>
    </Dialog>
  );
}

export default function SuppliersPage() {
  const { can } = useAuthed();
  const suppliers = useQuery((r, s) => r.listSuppliers(s), []);
  const payments = useQuery((r, s) => r.listSupplierPayments(s), []);
  const [editing, setEditing] = useState<SupplierView | "new" | null>(null);
  const [paying, setPaying] = useState<SupplierView | null>(null);

  const owed = (suppliers.data ?? []).reduce((a, s) => a + Math.max(0, s.balanceUsd), 0);
  const supplierRows = useMemo(() => suppliers.data ?? [], [suppliers.data]);
  const st = useTable(supplierRows, {
    sorters: {
      name: (s) => s.name,
      contact: (s) => s.contactName,
      purchases: (s) => s.purchaseCount,
      owed: (s) => s.balanceUsd,
    },
  });
  const [payFilter, setPayFilter] = useState("all");
  const paymentRows = useMemo(
    () => (payments.data ?? []).filter((p) => payFilter === "all" || p.supplierName === payFilter),
    [payments.data, payFilter],
  );
  const pt = useTable(paymentRows, {
    sorters: {
      when: (p) => p.timestamp,
      supplier: (p) => p.supplierName,
      from: (p) => p.accountName,
      amount: (p) => p.amountUsd,
    },
    initialSort: { key: "when", dir: "desc" },
    resetKey: payFilter,
  });

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-8">
      <PageHeader
        title="Suppliers"
        subtitle={`Balances are in USD. Total owed: ${formatMoney(owed, "USD")}.`}
        actions={
          can("suppliers.manage") && (
            <Button variant="gold" onClick={() => setEditing("new")}>
              <Plus className="size-4" aria-hidden />
              New supplier
            </Button>
          )
        }
      />
      {suppliers.error ? (
        <ErrorNote error={suppliers.error} onRetry={suppliers.reload} />
      ) : !suppliers.data ? (
        <Loading />
      ) : suppliers.data.length === 0 ? (
        <Empty title="No suppliers yet" />
      ) : (
        <TableWrap label="Suppliers">
          <thead>
            <tr>
              <SortTh label="Supplier" sortKey="name" {...st.th} />
              <SortTh label="Contact" sortKey="contact" {...st.th} />
              <th scope="col">Phone</th>
              <SortTh label="Purchases" sortKey="purchases" align="right" {...st.th} />
              <SortTh label="Owed" sortKey="owed" align="right" {...st.th} />
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {st.rows.map((s) => (
              <tr key={s.id}>
                <td className="font-semibold text-fg">{s.name}</td>
                <td>{s.contactName}</td>
                <td className="whitespace-nowrap">
                  <a
                    href={`tel:${s.phone}`}
                    className="inline-flex min-h-11 items-center hover:text-accent hover:underline"
                  >
                    {s.phone}
                  </a>
                </td>
                <td className="text-right tabular-nums">
                  {s.purchaseCount}
                  {s.openPurchases > 0 && (
                    <span className="block text-xs text-warn">{s.openPurchases} open</span>
                  )}
                </td>
                <td
                  className={`text-right font-semibold tabular-nums ${s.balanceUsd > 0 ? "text-warn" : ""}`}
                >
                  {formatMoney(s.balanceUsd, "USD")}
                </td>
                <td>
                  <div className="flex justify-end gap-2">
                    {can("purchases.pay") && s.balanceUsd > 0 && (
                      <Button variant="outline-accent" size="sm" onClick={() => setPaying(s)}>
                        Pay
                      </Button>
                    )}
                    {can("suppliers.manage") && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditing(s)}
                        aria-label={`Edit ${s.name}`}
                      >
                        Edit
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <Pagination pager={st.pager} noun="suppliers" />

      <Panel>
        <PanelTitle
          action={
            <Link
              href="/purchases/"
              className="inline-flex min-h-11 items-center text-[13px] text-accent hover:underline"
            >
              Purchases
            </Link>
          }
        >
          Payments to suppliers
        </PanelTitle>
        {payments.data && payments.data.length > 0 && (
          <label className="mb-3 flex items-center gap-2 text-sm text-muted">
            Supplier
            <Select
              value={payFilter}
              onChange={(e) => setPayFilter(e.target.value)}
              className="w-auto"
            >
              <option value="all">All suppliers</option>
              {[...new Set(payments.data.map((p) => p.supplierName))].sort().map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </label>
        )}
        {payments.error ? (
          <ErrorNote error={payments.error} onRetry={payments.reload} />
        ) : !payments.data ? (
          <Loading />
        ) : payments.data.length === 0 ? (
          <p className="m-0 text-sm text-muted">No payments yet.</p>
        ) : (
          <TableWrap label="Supplier payments">
            <thead>
              <tr>
                <SortTh label="When" sortKey="when" {...pt.th} />
                <SortTh label="Supplier" sortKey="supplier" {...pt.th} />
                <SortTh label="From" sortKey="from" {...pt.th} />
                <th scope="col">Reference</th>
                <SortTh label="Amount" sortKey="amount" align="right" {...pt.th} />
              </tr>
            </thead>
            <tbody>
              {pt.rows.map((p) => (
                <tr key={p.id}>
                  <td className="whitespace-nowrap text-muted">{formatDateTime(p.timestamp)}</td>
                  <td className="text-fg">{p.supplierName}</td>
                  <td>{p.accountName}</td>
                  <td className="text-muted">{p.reference || "—"}</td>
                  <td className="text-right tabular-nums">{formatMoney(p.amountUsd, "USD")}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
        <div className="mt-3">
          <Pagination pager={pt.pager} noun="payments" />
        </div>
      </Panel>

      {editing && (
        <SupplierDialog
          supplier={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {paying && (
        <PayDialog
          supplierId={paying.id}
          supplierName={paying.name}
          suggested={paying.balanceUsd}
          owed={paying.balanceUsd}
          onClose={() => setPaying(null)}
        />
      )}
    </div>
  );
}
