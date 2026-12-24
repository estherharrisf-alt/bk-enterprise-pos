"use client";

import { AlertTriangle } from "lucide-react";
import { Button, LinkButton, Panel } from "@/components/ui";

/** Shown in place of a screen that failed to render. The rest of the app keeps working. */
export default function ScreenError({ error, retry }: { error: unknown; retry: () => void }) {
  const message = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div className="mx-auto max-w-xl p-6">
      <Panel>
        <div role="alert" className="flex flex-col gap-4 p-2">
          <div className="flex items-center gap-3">
            <AlertTriangle className="size-6 text-accent" aria-hidden />
            <h1 className="font-display text-2xl font-bold">This screen could not open</h1>
          </div>
          <p className="text-sm text-muted">
            Nothing was saved from the step that failed. Your other records are safe on this device.
          </p>
          <p className="rounded-lg border border-line bg-panel-2 p-3 font-mono text-xs text-fg">
            {message}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button variant="gold" onClick={() => retry()}>
              Try again
            </Button>
            <LinkButton href="/">Go to my start screen</LinkButton>
          </div>
        </div>
      </Panel>
    </div>
  );
}
