"use client";

import { useId, useMemo, useState } from "react";
import { ArrowLeftRight, PiggyBank } from "lucide-react";
import type { AccountEntryType, ID } from "@/lib/types";
import type { AccountView } from "@/lib/data/views";
import { convert, formatMoney, formatRate, parseAmount } from "@/lib/domain/money";
import { formatDateTime } from "@/lib/domain/time";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import { Pagination, SortTh, useTable } from "@/components/table-tools";
import { DateRangeControl, useDateRange } from "@/components/date-range";
import {
  Button,
  Dialog,
  Empty,
  ErrorNote,
  Field,
  Loading,
  PageHeader,
  Panel,
  Segmented,
  Select,
  TableWrap,
  TextInput,
  cx,
  errorMessage,
  useToast,
} from "@/components/ui";

const ENTRY_LABEL: Record<AccountEntryType, string> = {
  opening: "Opening balance",
  sale_payment: "Sale",
  change_given: "Change given",
  refund: "Refund",
  expense: "Expense",
  supplier_payment: "Supplier payment",
  customer_payment: "Customer payment",
  transfer: "Transfer",
  owner_capital: "Owner capital",
  cashup_difference: "Cash-up difference",
};

function TransferDialog({ accounts, onClose }: { accounts: AccountView[]; onClose: () => void }) {
  const { repo, session, settings } = useAuthed();
  const toast = useToast();
  const ids = { from: useId(), to: useId(), amt: useId(), ref: useId() };
  const [fromId, setFrom] = useState<ID>(
    accounts.find((a) => a.kind === "card")?.id ?? accounts[0].id,
  );
  const [toId, setTo] = useState<ID>(accounts.find((a) => a.kind === "bank")?.id ?? accounts[1].id);
  const [amount, setAmount] = useState("");
  const [ref, setRef] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const from = accounts.find((a) => a.id === fromId)!;
  const to = accounts.find((a) => a.id === toId)!;
  const amt = parseAmount(amount, from.currency);
  async function submit() {
    setError(null);
    if (!amt) return setError("Enter the amount leaving the first account.");
    setBusy(true);
    try {
      await repo.transferBetweenAccounts(session, { fromId, toId, amount: amt, reference: ref });
      toast.ok(`Moved ${formatMoney(amt, from.currency)} from ${from.name} to ${to.name}.`);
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
      title="Move money between accounts"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gold" busy={busy} onClick={submit}>
            Record transfer
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="From" htmlFor={ids.from}>
            <Select id={ids.from} value={fromId} onChange={(e) => setFrom(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="To" htmlFor={ids.to}>
            <Select id={ids.to} value={toId} onChange={(e) => setTo(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={`Amount leaving (${from.currency})`} htmlFor={ids.amt}>
          <TextInput
            id={ids.amt}
            inputMode={from.currency === "USD" ? "decimal" : "numeric"}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        {amt && from.currency !== to.currency && (
          <p className="m-0 text-sm text-muted" role="status">
            {to.name} receives{" "}
            {formatMoney(
              convert(amt, from.currency, to.currency, settings.currentRate),
              to.currency,
            )}{" "}
            at today&apos;s rate of {formatRate(settings.currentRate)}.
          </p>
        )}
        <Field label="Reference (optional)" htmlFor={ids.ref}>
          <TextInput id={ids.ref} value={ref} onChange={(e) => setRef(e.target.value)} />
        </Field>
        <p className="m-0 text-xs text-faint">
          A transfer is not income or spending, so it does not change profit.
        </p>
        {error && <ErrorNote error={error} />}
      </div>
    </Dialog>
  );
}

function CapitalDialog({ accounts, onClose }: { accounts: AccountView[]; onClose: () => void }) {
  const { repo, session } = useAuthed();
  const toast = useToast();
  const ids = { acc: useId(), amt: useId(), ref: useId() };
  const [dir, setDir] = useState<"in" | "out">("in");
  const [accountId, setAccountId] = useState<ID>(
    accounts.find((a) => a.kind === "bank")?.id ?? accounts[0].id,
  );
  const [amount, setAmount] = useState("");
  const [ref, setRef] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const acc = accounts.find((a) => a.id === accountId)!;
  async function submit() {
    setError(null);
    const amt = parseAmount(amount, acc.currency);
    if (!amt) return setError("Enter an amount above zero.");
    setBusy(true);
    try {
      await repo.recordOwnerCapital(session, {
        accountId,
        amount: dir === "in" ? amt : -amt,
        reference: ref,
      });
      toast.ok(dir === "in" ? "Owner capital recorded." : "Owner drawing recorded.");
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
      title="Owner money in or out"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="gold" busy={busy} onClick={submit}>
            Record
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Segmented
          label="Direction"
          value={dir}
          onChange={setDir}
          options={[
            { value: "in", label: "Put money in" },
            { value: "out", label: "Take money out" },
          ]}
        />
        <Field label="Account" htmlFor={ids.acc}>
          <Select id={ids.acc} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={`Amount (${acc.currency})`} htmlFor={ids.amt}>
          <TextInput
            id={ids.amt}
            inputMode={acc.currency === "USD" ? "decimal" : "numeric"}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Note (optional)" htmlFor={ids.ref}>
          <TextInput id={ids.ref} value={ref} onChange={(e) => setRef(e.target.value)} />
        </Field>
        <p className="m-0 text-xs text-faint">
          Owner capital and drawings change the balance but are not sales or expenses.
        </p>
        {error && <ErrorNote error={error} />}
      </div>
    </Dialog>
  );
}

export default function AccountsPage() {
  const { can } = useAuthed();
  const accounts = useQuery((r, s) => r.listAccounts(s), []);
  const dr = useDateRange("week");
  const [accountId, setAccountId] = useState<ID | "all">("all");
  const [dialog, setDialog] = useState<"transfer" | "capital" | null>(null);
  const entries = useQuery(
    (r, s) =>
      r.listAccountEntries(s, {
        accountId: accountId === "all" ? undefined : accountId,
        range: dr.range,
      }),
    [accountId, dr.range.from.getTime(), dr.range.to.getTime()],
  );
  const owner = can("settings.manage");
  const [entryType, setEntryType] = useState<string>("all");
  const entryRows = useMemo(
    () => (entries.data ?? []).filter((e) => entryType === "all" || e.type === entryType),
    [entries.data, entryType],
  );
  // Amounts are only comparable within one account (one currency; entries store no rate).
  const oneAccount = accountId !== "all";
  const t = useTable(entryRows, {
    sorters: {
      when: (e) => e.timestamp,
      account: (e) => e.accountName,
      type: (e) => ENTRY_LABEL[e.type],
      by: (e) => e.userName,
      amount: (e) => (oneAccount ? e.amount : null),
    },
    initialSort: { key: "when", dir: "desc" },
    resetKey: `${accountId}|${entryType}|${dr.range.from.getTime()}|${dr.range.to.getTime()}`,
  });

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-8">
      <PageHeader
        title="Money accounts"
        subtitle="Each drawer, wallet and bank account keeps its own currency. Balances are the sum of their entries."
        actions={
          owner &&
          accounts.data && (
            <>
              <Button variant="outline-accent" onClick={() => setDialog("transfer")}>
                <ArrowLeftRight className="size-4" aria-hidden />
                Transfer
              </Button>
              <Button variant="outline" onClick={() => setDialog("capital")}>
                <PiggyBank className="size-4" aria-hidden />
                Owner money
              </Button>
            </>
          )
        }
      />
      {accounts.error ? (
        <ErrorNote error={accounts.error} onRetry={accounts.reload} />
      ) : !accounts.data ? (
        <Loading />
      ) : (
        <section aria-label="Balances" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {accounts.data.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={accountId === a.id}
              onClick={() => setAccountId(accountId === a.id ? "all" : a.id)}
              className={cx(
                "flex flex-col gap-1 rounded-2xl border bg-panel p-5 text-left transition-colors",
                accountId === a.id ? "border-accent" : "border-line-soft hover:border-line-strong",
              )}
            >
              <span className="text-sm text-muted">{a.name}</span>
              <span className="text-2xl font-bold tabular-nums">
                {formatMoney(a.balance, a.currency)}
              </span>
              <span className="text-xs text-faint">
                {accountId === a.id ? "Showing its entries · click to show all" : "Show entries"}
              </span>
            </button>
          ))}
        </section>
      )}

      <Panel>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-base font-semibold">
            {accountId === "all"
              ? "All entries"
              : `Entries · ${accounts.data?.find((a) => a.id === accountId)?.name}`}
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-muted">
              Type
              <Select
                value={entryType}
                onChange={(e) => setEntryType(e.target.value)}
                className="w-auto"
              >
                <option value="all">All types</option>
                {Object.entries(ENTRY_LABEL).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
            </label>
            <DateRangeControl {...dr} />
          </div>
        </div>
        {entries.error ? (
          <ErrorNote error={entries.error} onRetry={entries.reload} />
        ) : !entries.data ? (
          <Loading />
        ) : entryRows.length === 0 ? (
          <Empty title="No entries match" />
        ) : (
          <>
            <TableWrap label="Account entries">
              <thead>
                <tr>
                  <SortTh label="When" sortKey="when" {...t.th} />
                  <SortTh label="Account" sortKey="account" {...t.th} />
                  <SortTh label="Type" sortKey="type" {...t.th} />
                  <th scope="col">Reference</th>
                  <SortTh label="By" sortKey="by" {...t.th} />
                  {oneAccount ? (
                    <SortTh label="Amount" sortKey="amount" align="right" {...t.th} />
                  ) : (
                    <th scope="col" className="text-right">
                      Amount
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap text-muted">{formatDateTime(e.timestamp)}</td>
                    <td className="whitespace-nowrap">{e.accountName}</td>
                    <td className="whitespace-nowrap">{ENTRY_LABEL[e.type]}</td>
                    <td className="text-muted">{e.reference}</td>
                    <td className="whitespace-nowrap text-muted">{e.userName}</td>
                    <td
                      className={cx(
                        "text-right font-semibold tabular-nums whitespace-nowrap",
                        e.amount < 0 ? "text-bad" : "text-ok",
                      )}
                    >
                      {formatMoney(e.amount, e.currency, { sign: true })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            <div className="mt-3">
              <Pagination pager={t.pager} noun="entries" />
            </div>
          </>
        )}
      </Panel>
      {dialog === "transfer" && accounts.data && (
        <TransferDialog accounts={accounts.data} onClose={() => setDialog(null)} />
      )}
      {dialog === "capital" && accounts.data && (
        <CapitalDialog accounts={accounts.data} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
