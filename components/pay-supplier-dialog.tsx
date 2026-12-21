"use client";

import { useId, useState } from "react";
import type { ID } from "@/lib/types";
import { formatMoney, parseAmount, toInputValue } from "@/lib/domain/money";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import {
  Button,
  Dialog,
  ErrorNote,
  Field,
  Select,
  TextInput,
  errorMessage,
  useToast,
} from "@/components/ui";

/** Record a USD payment to a supplier, optionally against one purchase. */
export function PayDialog({
  supplierId,
  supplierName,
  purchaseId,
  suggested,
  owed,
  onClose,
}: {
  supplierId: ID;
  supplierName: string;
  purchaseId?: ID;
  suggested: number;
  owed: number;
  onClose: () => void;
}) {
  const { repo, session } = useAuthed();
  const toast = useToast();
  const accounts = useQuery((r, s) => r.listAccounts(s), []);
  const usd = (accounts.data ?? []).filter((a) => a.currency === "USD");
  const ids = { amt: useId(), acc: useId(), ref: useId() };
  const [amount, setAmount] = useState(toInputValue(Math.max(0, suggested), "USD"));
  const [accountId, setAccountId] = useState<ID>("");
  const [ref, setRef] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = accountId || usd.find((a) => a.kind === "bank")?.id || usd[0]?.id || "";
  async function submit() {
    setError(null);
    const cents = parseAmount(amount, "USD");
    if (!cents) return setError("Enter an amount like 150.00.");
    setBusy(true);
    try {
      await repo.paySupplier(session, {
        supplierId,
        purchaseId,
        amountUsd: cents,
        accountId: chosen,
        reference: ref,
      });
      toast.ok(`Paid ${formatMoney(cents, "USD")} to ${supplierName}.`);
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
      title={`Pay ${supplierName}`}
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
          {supplierName} is owed {formatMoney(owed, "USD")} in total. Supplier balances are kept in
          USD.
        </p>
        <Field label="Amount (USD)" htmlFor={ids.amt}>
          <TextInput
            id={ids.amt}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Paid from" htmlFor={ids.acc}>
          <Select id={ids.acc} value={chosen} onChange={(e) => setAccountId(e.target.value)}>
            {usd.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {formatMoney(a.balance, "USD")}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Reference (transfer no. or note)" htmlFor={ids.ref}>
          <TextInput id={ids.ref} value={ref} onChange={(e) => setRef(e.target.value)} />
        </Field>
        {error && <ErrorNote error={error} />}
      </div>
    </Dialog>
  );
}
