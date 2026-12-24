"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { useApp } from "@/lib/state/app-state";
import { ConfirmDialog, cx, errorMessage, useToast } from "@/components/ui";

/** "Reset demo": puts the original sample data back, after a confirmation. */
export function ResetDemoButton({ className }: { className?: string }) {
  const { resetDemo, ready } = useApp();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const router = useRouter();

  return (
    <>
      <button
        type="button"
        disabled={!ready}
        onClick={() => setConfirm(true)}
        className={cx(
          "no-print inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-xs font-medium text-muted transition-colors hover:bg-raised hover:text-fg disabled:opacity-50",
          className,
        )}
      >
        <RotateCcw className="size-3.5" aria-hidden />
        Reset demo data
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
    </>
  );
}
