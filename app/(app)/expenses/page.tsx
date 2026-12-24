"use client";

import { useId, useMemo, useState } from "react";
import { EXPENSE_CATEGORIES, type ExpenseCategory, type ID } from "@/lib/types";
import { convert, formatMoney, parseAmount } from "@/lib/domain/money";
import { dayKey, formatDate, parseDayKey } from "@/lib/domain/time";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import { Pagination, SortTh, useTable } from "@/components/table-tools";
import { DateRangeControl, useDateRange } from "@/components/date-range";
import {
  Button,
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

function ExpenseForm() {
  const { repo, session } = useAuthed();
  const toast = useToast();
  const accounts = useQuery((r, s) => r.listAccounts(s), []);
  const ids = { day: useId(), cat: useId(), desc: useId(), amt: useId(), acc: useId() };
  const [day, setDay] = useState(dayKey(new Date()));
  const [category, setCategory] = useState<ExpenseCategory>("Transport");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState<ID>("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = accounts.data ?? [];
  const chosen = list.find((a) => a.id === accountId) ?? list.find((a) => a.kind === "cash_lrd");
  const currency = chosen?.currency ?? "LRD";

  async function submit() {
    setError(null);
    const amt = parseAmount(amount, currency);
    if (!amt)
      return setError(
        currency === "USD" ? "Enter an amount like 12.50." : "Enter a whole number of L$.",
      );
    setBusy(true);
    try {
      const date =
        day === dayKey(new Date())
          ? new Date().toISOString()
          : new Date(parseDayKey(day).getTime() + 12 * 3_600_000).toISOString();
      await repo.recordExpense(session, {
        date,
        category,
        description,
        amount: amt,
        accountId: chosen!.id,
      });
      toast.ok(`${category} expense of ${formatMoney(amt, currency)} recorded.`);
      setDescription("");
      setAmount("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <PanelTitle>Record an expense</PanelTitle>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[150px_170px_1fr_200px_150px]">
        <Field label="Date" htmlFor={ids.day}>
          <TextInput
            id={ids.day}
            type="date"
            value={day}
            max={dayKey(new Date())}
            onChange={(e) => e.target.value && setDay(e.target.value)}
          />
        </Field>
        <Field label="Category" htmlFor={ids.cat}>
          <Select
            id={ids.cat}
            value={category}
            onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
          >
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="What was it for" htmlFor={ids.desc}>
          <TextInput
            id={ids.desc}
            value={description}
            placeholder="e.g. Keke to the port for a delivery"
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <Field label="Paid from" htmlFor={ids.acc}>
          <Select
            id={ids.acc}
            value={chosen?.id ?? ""}
            onChange={(e) => setAccountId(e.target.value)}
          >
            {list.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={`Amount (${currency === "USD" ? "$" : "L$"})`} htmlFor={ids.amt}>
          <TextInput
            id={ids.amt}
            inputMode={currency === "USD" ? "decimal" : "numeric"}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
      </div>
      {error && (
        <div className="mt-4">
          <ErrorNote error={error} />
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-xs text-faint">
          The amount is in the currency of the account it came out of, and is taken off that
          account&apos;s balance.
        </p>
        <Button variant="gold" busy={busy} onClick={submit}>
          Save expense
        </Button>
      </div>
    </Panel>
  );
}

export default function ExpensesPage() {
  const { settings } = useAuthed();
  const dr = useDateRange("month");
  const expenses = useQuery(
    (r, s) => r.listExpenses(s, { range: dr.range }),
    [dr.range.from.getTime(), dr.range.to.getTime()],
  );
  const [cat, setCat] = useState<ExpenseCategory | "all">("all");

  const summary = useMemo(() => {
    const rows = new Map<string, { usd: number; lrd: number; eqUsd: number; n: number }>();
    for (const e of expenses.data ?? []) {
      const r = rows.get(e.category) ?? { usd: 0, lrd: 0, eqUsd: 0, n: 0 };
      if (e.currency === "USD") r.usd += e.amount;
      else r.lrd += e.amount;
      r.eqUsd += convert(e.amount, e.currency, "USD", e.exchangeRate);
      r.n += 1;
      rows.set(e.category, r);
    }
    return [...rows.entries()].sort((a, b) => b[1].eqUsd - a[1].eqUsd);
  }, [expenses.data]);
  const totalEq = summary.reduce((a, [, r]) => a + r.eqUsd, 0);
  const list = useMemo(
    () => (expenses.data ?? []).filter((e) => cat === "all" || e.category === cat),
    [expenses.data, cat],
  );
  const t = useTable(list, {
    sorters: {
      date: (e) => e.date,
      category: (e) => e.category,
      description: (e) => e.description,
      from: (e) => e.accountName,
      by: (e) => e.userName,
      // Mixed currencies sort by USD value at each expense's own rate.
      amount: (e) => convert(e.amount, e.currency, "USD", e.exchangeRate),
    },
    initialSort: { key: "date", dir: "desc" },
    resetKey: `${cat}|${dr.range.from.getTime()}|${dr.range.to.getTime()}`,
  });

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-8">
      <PageHeader
        title="Expenses"
        subtitle="Running costs of the shop. Stock bought for resale is a purchase, not an expense."
      />
      <ExpenseForm />
      <DateRangeControl {...dr} />
      {expenses.error ? (
        <ErrorNote error={expenses.error} onRetry={expenses.reload} />
      ) : !expenses.data ? (
        <Loading />
      ) : (
        <div className="flex flex-wrap items-start gap-4">
          <Panel className="min-w-0 flex-[1_1_320px]">
            <PanelTitle>By category</PanelTitle>
            {summary.length === 0 ? (
              <p className="m-0 text-sm text-muted">No expenses in this period.</p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
                {summary.map(([c, r]) => (
                  <li key={c}>
                    <button
                      type="button"
                      aria-pressed={cat === c}
                      onClick={() => setCat(cat === c ? "all" : (c as ExpenseCategory))}
                      className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 text-left ${cat === c ? "bg-gold-tint text-accent" : "hover:bg-raised"}`}
                    >
                      <span>
                        {c} <span className="text-xs text-faint">· {r.n}</span>
                      </span>
                      <span className="text-right tabular-nums">
                        {[r.usd && formatMoney(r.usd, "USD"), r.lrd && formatMoney(r.lrd, "LRD")]
                          .filter(Boolean)
                          .join(" + ")}
                      </span>
                    </button>
                  </li>
                ))}
                <li className="mt-1 flex justify-between border-t border-line-soft px-3 pt-3 font-semibold">
                  <span>Total, in USD</span>
                  <span className="tabular-nums">{formatMoney(totalEq, "USD")}</span>
                </li>
              </ul>
            )}
            <p className="mt-3 mb-0 text-xs text-faint">
              USD total converts each LRD expense at the rate on its day (today{" "}
              {(settings.currentRate / 100).toFixed(2)}).
            </p>
          </Panel>
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
            {cat !== "all" && (
              <div className="flex items-center gap-3 text-sm">
                Showing {cat} only.
                <Button variant="ghost" size="sm" onClick={() => setCat("all")}>
                  Show all
                </Button>
              </div>
            )}
            {list.length === 0 ? (
              <Empty title="No expenses in this period" />
            ) : (
              <TableWrap label="Expenses">
                <thead>
                  <tr>
                    <SortTh label="Date" sortKey="date" {...t.th} />
                    <SortTh label="Category" sortKey="category" {...t.th} />
                    <SortTh label="Description" sortKey="description" {...t.th} />
                    <SortTh label="Paid from" sortKey="from" {...t.th} />
                    <SortTh label="By" sortKey="by" {...t.th} />
                    <SortTh label="Amount" sortKey="amount" align="right" {...t.th} />
                  </tr>
                </thead>
                <tbody>
                  {t.rows.map((e) => (
                    <tr key={e.id}>
                      <td className="whitespace-nowrap text-muted">{formatDate(e.date)}</td>
                      <td>{e.category}</td>
                      <td className="text-fg">{e.description}</td>
                      <td className="whitespace-nowrap text-muted">{e.accountName}</td>
                      <td className="whitespace-nowrap text-muted">{e.userName}</td>
                      <td className="text-right tabular-nums">
                        {formatMoney(e.amount, e.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
            <Pagination pager={t.pager} noun="expenses" />
          </div>
        </div>
      )}
    </div>
  );
}
