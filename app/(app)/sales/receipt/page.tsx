"use client";

import { Suspense, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Printer, RotateCcw, ShoppingBag } from "lucide-react";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import { Receipt } from "@/components/receipt";
import { Button, ErrorNote, LinkButton, Loading, Pill } from "@/components/ui";

function ReceiptView() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const autoPrint = params.get("print") === "1";
  const { settings, can } = useAuthed();
  const sale = useQuery((r, s) => r.getSale(s, id), [id]);
  const printed = useRef(false);

  useEffect(() => {
    if (!autoPrint || !sale.data || printed.current) return;
    printed.current = true;
    // Let the logo and fonts settle before opening the print dialog.
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, [autoPrint, sale.data]);

  if (!id)
    return (
      <div className="p-6">
        <ErrorNote error="No receipt chosen." />
      </div>
    );
  if (sale.loading) return <Loading label="Loading receipt…" />;
  if (sale.error || !sale.data)
    return (
      <div className="p-6">
        <ErrorNote error={sale.error ?? "Receipt not found."} />
      </div>
    );
  const s = sale.data;

  return (
    <div className="flex flex-col items-center gap-6 p-4 sm:p-8">
      <div className="no-print flex w-full max-w-3xl flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-2xl font-bold">Receipt {s.receiptNo}</h1>
          <div className="flex flex-wrap gap-2">
            <Pill tone="ok">Sale saved</Pill>
            {s.returnIds.length > 0 && <Pill tone="warn">Has returns</Pill>}
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button variant="gold" onClick={() => window.print()}>
            <Printer className="size-4" aria-hidden />
            Print receipt
          </Button>
          {can("pos.sell") && (
            <LinkButton href="/sell/" variant="outline">
              <ShoppingBag className="size-4" aria-hidden />
              New sale
            </LinkButton>
          )}
          {can("returns.create") && (
            <LinkButton href={`/returns/?sale=${s.id}`} variant="outline">
              <RotateCcw className="size-4" aria-hidden />
              Return items
            </LinkButton>
          )}
          <LinkButton href="/sales/" variant="ghost">
            <ArrowLeft className="size-4" aria-hidden />
            Sales history
          </LinkButton>
        </div>
      </div>
      <div className="rounded-sm shadow-[0_10px_40px_rgba(0,0,0,0.6)]">
        <Receipt sale={s} settings={settings} />
      </div>
      <p className="no-print m-0 max-w-md text-center text-xs text-faint">
        Prints at 80mm on a thermal printer, or on any printer from the browser. Logo prints in
        grayscale.
      </p>
    </div>
  );
}

export default function ReceiptPage() {
  return (
    <Suspense fallback={<Loading label="Loading receipt…" />}>
      <ReceiptView />
    </Suspense>
  );
}
