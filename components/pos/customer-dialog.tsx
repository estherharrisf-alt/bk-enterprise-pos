"use client";

import { useId, useState } from "react";
import { useAuthed } from "@/lib/state/app-state";
import type { CustomerView } from "@/lib/data/views";
import { formatMoney } from "@/lib/domain/money";
import { Button, Dialog, Field, TextInput, cx, errorMessage } from "@/components/ui";

export function CustomerDialog({
  customers,
  currentId,
  onClose,
  onPick,
}: {
  customers: CustomerView[];
  currentId: string | null;
  onClose: () => void;
  onPick: (c: CustomerView | null) => void;
}) {
  const { repo, session } = useAuthed();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const searchId = useId();
  const nameId = useId();
  const phoneId = useId();
  const list = customers.filter(
    (c) =>
      !q ||
      c.name.toLowerCase().includes(q.toLowerCase()) ||
      c.phone.replace(/\s/g, "").includes(q.replace(/\s/g, "")),
  );

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const id = await repo.saveCustomer(session, { name, phone, creditLimitLrd: 0 });
      const fresh = (await repo.listCustomers(session)).find((c) => c.id === id)!;
      onPick(fresh);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title="Customer" tone="paper" wide>
      {adding ? (
        <div className="flex flex-col gap-4">
          <Field tone="paper" label="Name" htmlFor={nameId} error={error}>
            <TextInput
              tone="paper"
              id={nameId}
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field tone="paper" label="Phone" htmlFor={phoneId}>
            <TextInput
              tone="paper"
              id={phoneId}
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </Field>
          <p className="m-0 text-xs text-ink-muted">
            New customers start with no credit. A manager can set a credit limit later.
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="paper" onClick={() => setAdding(false)}>
              Back
            </Button>
            <Button variant="ink" busy={busy} onClick={add}>
              Add and select
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <Field tone="paper" label="Search by name or phone" htmlFor={searchId}>
            <TextInput
              tone="paper"
              id={searchId}
              type="search"
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </Field>
          <ul className="m-0 flex max-h-[45dvh] list-none flex-col gap-1.5 overflow-y-auto p-0">
            <li>
              <button
                type="button"
                onClick={() => onPick(null)}
                className={cx(
                  "flex min-h-12 w-full items-center rounded-lg border px-3 text-left text-sm",
                  currentId === null
                    ? "border-ink-2 bg-highlight"
                    : "border-paper-border hover:bg-paper-2",
                )}
              >
                <strong>Walk-in</strong>
                <span className="ml-2 text-ink-muted">no customer record</span>
              </button>
            </li>
            {list.map((c) => {
              const headroom = c.creditLimitLrd - c.balanceLrd;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onPick(c)}
                    className={cx(
                      "flex min-h-12 w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border px-3 py-2 text-left text-sm",
                      currentId === c.id
                        ? "border-ink-2 bg-highlight"
                        : "border-paper-border hover:bg-paper-2",
                    )}
                  >
                    <span>
                      <strong>{c.name}</strong> <span className="text-ink-muted">· {c.phone}</span>
                    </span>
                    <span className="text-xs text-ink-muted">
                      {c.balanceLrd > 0
                        ? `Owes ${formatMoney(c.balanceLrd, "LRD")}`
                        : c.balanceLrd < 0
                          ? `Store credit ${formatMoney(-c.balanceLrd, "LRD")}`
                          : "No balance"}
                      {" · "}
                      {c.creditLimitLrd > 0
                        ? `credit available ${formatMoney(Math.max(0, headroom), "LRD")}`
                        : "no credit"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex justify-end">
            <Button variant="paper" onClick={() => setAdding(true)}>
              Add a new customer
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
