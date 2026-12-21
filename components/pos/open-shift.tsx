"use client";

import { useId, useState, type FormEvent } from "react";
import { useAuthed } from "@/lib/state/app-state";
import { parseAmount, toInputValue } from "@/lib/domain/money";
import { Button, Field, Panel, TextInput, errorMessage, useToast } from "@/components/ui";

/** Open a till shift with opening floats in each currency. */
export function OpenShiftPanel({ intro }: { intro?: string }) {
  const { repo, session, settings } = useAuthed();
  const toast = useToast();
  const [usd, setUsd] = useState(toInputValue(2000, "USD"));
  const [lrd, setLrd] = useState("5000");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const usdId = useId();
  const lrdId = useId();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const u = parseAmount(usd, "USD");
    const l = parseAmount(lrd, "LRD");
    if (u === null || l === null) {
      setError("Enter the floats as numbers, e.g. 20 and 5000.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await repo.openShift(session, { usd: u, lrd: l });
      toast.ok("Shift opened. You can start selling.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel className="mx-auto w-full max-w-lg">
      <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
        <div className="flex flex-col gap-1.5">
          <h2 className="m-0 text-xl font-bold">Open your shift · {settings.till}</h2>
          <p className="m-0 text-sm text-muted">
            {intro ??
              "Count the opening float in each drawer. It is added to what is expected at cash-up."}
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Opening float · USD ($)" htmlFor={usdId}>
            <TextInput
              id={usdId}
              inputMode="decimal"
              value={usd}
              onChange={(e) => setUsd(e.target.value)}
            />
          </Field>
          <Field label="Opening float · LRD (L$)" htmlFor={lrdId}>
            <TextInput
              id={lrdId}
              inputMode="numeric"
              value={lrd}
              onChange={(e) => setLrd(e.target.value)}
            />
          </Field>
        </div>
        {error && (
          <p role="alert" className="m-0 text-sm text-bad">
            {error}
          </p>
        )}
        <Button type="submit" variant="gold" size="lg" busy={busy}>
          Open shift
        </Button>
      </form>
    </Panel>
  );
}
