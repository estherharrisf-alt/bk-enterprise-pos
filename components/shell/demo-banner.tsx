"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { useApp } from "@/lib/state/app-state";
import { ConfirmDialog, errorMessage, useToast } from "@/components/ui";

/** Always-visible notice that this is a demo, with the "Reset demo" control. */
export function DemoBanner() {
  const { resetDemo, ready } = useApp();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const router = useRouter();

  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-accent/30 bg-gold-tint px-4 py-1.5 text-xs text-accent-strong">
      <p className="m-0">
        <strong className="font-semibold">Demo</strong> · sample data, no server. Everything you do
        is saved only in this browser.
      </p>
      <button
        type="button"
        disabled={!ready}
        onClick={() => setConfirm(true)}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 font-semibold text-accent underline-offset-2 hover:underline"
      >
        <RotateCcw className="size-3.5" aria-hidden />
        Reset demo
      </button>
      <ConfirmDialog
        open={confirm}
        title="Reset the demo?"
        confirmLabel="Reset to sample data"
        danger
        busy={busy}
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await resetDemo();
            toast.ok("Demo reset. The original sample data is back.");
            setConfirm(false);
            router.refresh();
          } catch (e) {
            toast.error(errorMessage(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        This removes every sale, delivery, return and change made in this browser and restores the
        original sample data. It cannot be undone.
      </ConfirmDialog>
    </div>
  );
}
