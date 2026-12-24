"use client";

import { Suspense, useId, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Plus, Search } from "lucide-react";
import type { CustomerEntryType } from "@/lib/types";
import type { CustomerView } from "@/lib/data/views";
import { formatMoney, parseAmount, toInputValue } from "@/lib/domain/money";
import { formatDateTime } from "@/lib/domain/time";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import { Pagination, SortTh, useTable } from "@/components/table-tools";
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

const ENTRY_LABEL: Record<CustomerEntryType, string> = {
  opening: "Opening balance",
  credit_sale: "Credit sale",
  payment: "Payment received",
  store_credit: "Store credit",
};

function CustomerDialog({ customer, onClose }: { customer?: CustomerView; onClose: () => void }) {
  const { repo, session, can } = useAuthed();
  const toast = useToast();
  const ids = { name: useId(), phone: useId(), limit: useId() };
  const [name, setName] = useState(customer?.name ?? "");
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [limit, setLimit] = useState(customer ? String(customer.creditLimitLrd) : "0");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canLimit = can("customers.manage");
  async function save() {
    setError(null);
    const lim = parseAmount(limit || "0", "LRD");
    if (lim === null) return setError("Credit limit must be a whole number of Liberian dollars.");
    setBusy(true);
    try {
      await repo.saveCustomer(session, { id: customer?.id, name, phone, creditLimitLrd: lim });
      toast.ok(customer ? "Customer updated." : `${name} added.`);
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
      title={customer ? `Edit ${customer.name}` : "New customer"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gold" busy={busy} onClick={save}>
            Save customer
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Name" htmlFor={ids.name}>
          <TextInput id={ids.name} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Phone" htmlFor={ids.phone}>
          <TextInput
            id={ids.phone}
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
        <Field
          label="Credit limit (L$)"
          htmlFor={ids.limit}
          hint={
            canLimit
              ? "How much this customer may owe at most. 0 means no credit."
              : "Only the owner or a manager can give credit."
          }
        >
          <TextInput
            id={ids.limit}
            inputMode="numeric"
            value={limit}
            disabled={!canLimit}
            onChange={(e) => setLimit(e.target.value)}
          />
        </Field>
        {error && <ErrorNote error={error} />}
      </div>
    </Dialog>
  );
}

function PaymentDialog({ customer, onClose }: { customer: CustomerView; onClose: () => void }) {
  const { repo, session } = useAuthed();
  const toast = useToast();
  const accounts = useQuery((r, s) => r.listAccounts(s), []);
  const lrd = (accounts.data ?? []).filter((a) => a.currency === "LRD");
  const ids = { amt: useId(), acc: useId(), ref: useId() };
  const [amount, setAmount] = useState(toInputValue(Math.max(0, customer.balanceLrd), "LRD"));
  const [accountId, setAccountId] = useState("");
  const [ref, setRef] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = accountId || lrd[0]?.id || "";
  const needsRef = lrd.find((a) => a.id === chosen)?.kind !== "cash_lrd";
  async function submit() {
    setError(null);
    const amt = parseAmount(amount, "LRD");
    if (!amt) return setError("Enter a whole number of Liberian dollars.");
    if (needsRef && !ref.trim()) return setError("Enter the mobile money transaction reference.");
    setBusy(true);
    try {
      await repo.recordCustomerPayment(session, {
        customerId: customer.id,
        amountLrd: amt,
        accountId: chosen,
        reference: ref,
      });
      toast.ok(`Received ${formatMoney(amt, "LRD")} from ${customer.name}.`);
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
      title={`Payment from ${customer.name}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gold" busy={busy} onClick={submit}>
            Record payment
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="m-0 text-sm text-muted">
          Owes {formatMoney(customer.balanceLrd, "LRD")}. Customer accounts are kept in Liberian
          dollars.
        </p>
        <Field label="Amount (L$)" htmlFor={ids.amt}>
          <TextInput
            id={ids.amt}
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Received into" htmlFor={ids.acc}>
          <Select id={ids.acc} value={chosen} onChange={(e) => setAccountId(e.target.value)}>
            {lrd.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={needsRef ? "Transaction reference" : "Note (optional)"}
          htmlFor={ids.ref}
          hint="Recorded only — no money is moved by this demo."
        >
          <TextInput id={ids.ref} value={ref} onChange={(e) => setRef(e.target.value)} />
        </Field>
        {error && <ErrorNote error={error} />}
      </div>
    </Dialog>
  );
}

function CustomerDetail({ c, onBack }: { c: CustomerView; onBack: () => void }) {
  const { can } = useAuthed();
  const entries = useQuery((r, s) => r.listCustomerEntries(s, c.id), [c.id]);
  const entryRows = useMemo(() => entries.data ?? [], [entries.data]);
  const lt = useTable(entryRows, {
    sorters: { when: (e) => e.timestamp, amount: (e) => e.amountLrd },
    initialSort: { key: "when", dir: "desc" },
  });
  const [dialog, setDialog] = useState<"edit" | "pay" | null>(null);
  const available = c.creditLimitLrd - Math.max(0, c.balanceLrd);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden />
          All customers
        </Button>
        {can("customers.manage") && (
          <div className="flex gap-2">
            {c.balanceLrd > 0 && (
              <Button variant="gold" onClick={() => setDialog("pay")}>
                Record payment
              </Button>
            )}
            <Button variant="outline" onClick={() => setDialog("edit")}>
              Edit
            </Button>
          </div>
        )}
      </div>
      <section aria-label="Account summary" className="grid gap-4 sm:grid-cols-3">
        {[
          ["Owes the shop", formatMoney(Math.max(0, c.balanceLrd), "LRD")],
          [
            c.balanceLrd < 0 ? "Store credit held" : "Credit limit",
            c.balanceLrd < 0
              ? formatMoney(-c.balanceLrd, "LRD")
              : formatMoney(c.creditLimitLrd, "LRD"),
          ],
          ["Available credit", formatMoney(Math.max(0, available), "LRD")],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-line-soft bg-panel p-5">
            <div className="text-xs text-muted">{label}</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
          </div>
        ))}
      </section>
      <Panel>
        <PanelTitle>Account history</PanelTitle>
        {entries.error ? (
          <ErrorNote error={entries.error} onRetry={entries.reload} />
        ) : !entries.data ? (
          <Loading />
        ) : entries.data.length === 0 ? (
          <p className="m-0 text-sm text-muted">No credit, payments or store credit yet.</p>
        ) : (
          <>
            <TableWrap label="Customer account history">
              <thead>
                <tr>
                  <SortTh label="When" sortKey="when" {...lt.th} />
                  <th scope="col">What</th>
                  <th scope="col">Reference</th>
                  <th scope="col">By</th>
                  <SortTh label="Amount" sortKey="amount" align="right" {...lt.th} />
                </tr>
              </thead>
              <tbody>
                {lt.rows.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap text-muted">{formatDateTime(e.timestamp)}</td>
                    <td>{ENTRY_LABEL[e.type]}</td>
                    <td className="text-muted">{e.reference || "—"}</td>
                    <td className="text-muted">{e.userName}</td>
                    <td
                      className={`text-right tabular-nums ${e.amountLrd > 0 ? "text-warn" : "text-ok"}`}
                    >
                      {formatMoney(e.amountLrd, "LRD", { sign: true })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            <div className="mt-3">
              <Pagination pager={lt.pager} noun="entries" />
            </div>
          </>
        )}
        <p className="mt-3 mb-0 text-xs text-faint">
          Plus means the customer owes more; minus is a payment or store credit. USD credit sales
          are converted at the rate stored on the sale.
        </p>
      </Panel>
      {dialog === "edit" && <CustomerDialog customer={c} onClose={() => setDialog(null)} />}
      {dialog === "pay" && <PaymentDialog customer={c} onClose={() => setDialog(null)} />}
    </div>
  );
}

function Customers() {
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useAuthed();
  const customers = useQuery((r, s) => r.listCustomers(s), []);
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"all" | "owes" | "over" | "credit" | "settled">("all");
  const [adding, setAdding] = useState(false);
  const id = params.get("id");

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (customers.data ?? [])
      .filter((c) => !term || c.name.toLowerCase().includes(term) || c.phone.includes(term))
      .filter((c) =>
        show === "all"
          ? true
          : show === "owes"
            ? c.balanceLrd > 0
            : show === "over"
              ? c.balanceLrd > c.creditLimitLrd
              : show === "credit"
                ? c.balanceLrd < 0
                : c.balanceLrd === 0,
      )
      .sort((a, b) => b.balanceLrd - a.balanceLrd || a.name.localeCompare(b.name));
  }, [customers.data, q, show]);
  const t = useTable(list, {
    sorters: {
      name: (c) => c.name,
      phone: (c) => c.phone,
      purchases: (c) => c.saleCount,
      limit: (c) => c.creditLimitLrd,
      balance: (c) => c.balanceLrd,
    },
    resetKey: `${q}|${show}`,
  });
  const owed = (customers.data ?? []).reduce((a, c) => a + Math.max(0, c.balanceLrd), 0);
  const selected = id ? customers.data?.find((c) => c.id === id) : undefined;

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-8">
      <PageHeader
        title={selected ? selected.name : "Customers"}
        subtitle={
          selected
            ? `${selected.phone || "No phone"} · ${selected.saleCount} purchases`
            : `Credit is kept in Liberian dollars. Owed to the shop: ${formatMoney(owed, "LRD")}.`
        }
        actions={
          !selected &&
          can("pos.sell") && (
            <Button variant="gold" onClick={() => setAdding(true)}>
              <Plus className="size-4" aria-hidden />
              New customer
            </Button>
          )
        }
      />
      {customers.error ? (
        <ErrorNote error={customers.error} onRetry={customers.reload} />
      ) : !customers.data ? (
        <Loading />
      ) : selected ? (
        <CustomerDetail c={selected} onBack={() => router.push("/customers/")} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <label className="relative min-w-[240px] flex-[1_1_320px] max-w-md">
              <span className="sr-only">Search customers</span>
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint"
                aria-hidden
              />
              <TextInput
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search name or phone"
                className="pl-10"
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-muted">
              Show
              <Select
                value={show}
                onChange={(e) => setShow(e.target.value as typeof show)}
                className="min-w-40"
              >
                <option value="all">All customers</option>
                <option value="owes">Owes the shop</option>
                <option value="over">Over credit limit</option>
                <option value="credit">Has store credit</option>
                <option value="settled">Settled</option>
              </Select>
            </label>
          </div>
          {list.length === 0 ? (
            <Empty title="No customers match" />
          ) : (
            <TableWrap label="Customers">
              <thead>
                <tr>
                  <SortTh label="Customer" sortKey="name" {...t.th} />
                  <SortTh label="Phone" sortKey="phone" {...t.th} />
                  <SortTh label="Purchases" sortKey="purchases" align="right" {...t.th} />
                  <SortTh label="Credit limit" sortKey="limit" align="right" {...t.th} />
                  <SortTh label="Balance" sortKey="balance" align="right" {...t.th} />
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {t.rows.map((c) => {
                  const over = c.balanceLrd > c.creditLimitLrd;
                  return (
                    <tr key={c.id}>
                      <td>
                        <button
                          type="button"
                          onClick={() => router.push(`/customers/?id=${c.id}`)}
                          className="min-h-11 text-left font-semibold text-fg hover:text-accent hover:underline"
                        >
                          {c.name}
                        </button>
                      </td>
                      <td className="whitespace-nowrap text-muted">{c.phone || "—"}</td>
                      <td className="text-right tabular-nums">{c.saleCount}</td>
                      <td className="text-right tabular-nums">
                        {formatMoney(c.creditLimitLrd, "LRD")}
                      </td>
                      <td className="text-right font-semibold tabular-nums">
                        {formatMoney(c.balanceLrd, "LRD")}
                      </td>
                      <td>
                        {c.balanceLrd < 0 ? (
                          <Pill tone="ok">Has store credit</Pill>
                        ) : over ? (
                          <Pill tone="bad">Over limit</Pill>
                        ) : c.balanceLrd > 0 ? (
                          <Pill tone="warn">Owes</Pill>
                        ) : (
                          <Pill>Settled</Pill>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          )}
          <Pagination pager={t.pager} noun="customers" />
        </>
      )}
      {adding && <CustomerDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

export default function CustomersPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Customers />
    </Suspense>
  );
}
