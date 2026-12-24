"use client";

import { useId, useState } from "react";
import type { ID } from "@/lib/types";
import type { CatalogueProduct } from "@/lib/data/views";
import { Field, Select } from "@/components/ui";
import { matchCode } from "@/lib/domain/scan";
import { ScanButton, ScannerDialog, type ScanFeedback } from "@/components/scanner/scanner-dialog";

/** Two linked selects, product then size/colour, or scan the item's barcode. */
export function VariationPicker({
  catalogue,
  value,
  onChange,
  initialProductId,
  showStock = true,
}: {
  catalogue: CatalogueProduct[];
  value: ID | "";
  onChange: (variationId: ID | "") => void;
  initialProductId?: ID;
  showStock?: boolean;
}) {
  const pid = useId();
  const vid = useId();
  const owner = catalogue.find((p) => p.variations.some((v) => v.id === value));
  const [productId, setProductId] = useState<ID>(owner?.id ?? initialProductId ?? "");
  const product = catalogue.find((p) => p.id === (owner?.id ?? productId));
  const sorted = [...catalogue].sort((a, b) => a.name.localeCompare(b.name));
  const [scanning, setScanning] = useState(false);

  function onScan(code: string): ScanFeedback {
    const m = matchCode(catalogue, code);
    if (m.kind !== "variation")
      return {
        tone: "bad",
        message:
          m.kind === "receipt"
            ? `${m.receiptNo} is a receipt, not an item.`
            : `${m.code} is not in the catalogue.`,
      };
    setProductId(m.product.id);
    onChange(m.variation.id);
    return {
      tone: "ok",
      message: `Chose ${m.product.name} · ${m.variation.size} · ${m.variation.colour}.`,
      done: true,
    };
  }

  return (
    <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <Field label="Product" htmlFor={pid}>
        <Select
          id={pid}
          value={product?.id ?? ""}
          onChange={(e) => {
            setProductId(e.target.value);
            onChange("");
          }}
        >
          <option value="">Choose a product…</option>
          {sorted.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.sku})
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Size and colour" htmlFor={vid}>
        <Select
          id={vid}
          value={value}
          disabled={!product}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{product ? "Choose size and colour…" : "Choose a product first"}</option>
          {product?.variations.map((v) => (
            <option key={v.id} value={v.id}>
              {v.size} · {v.colour}
              {showStock ? ` — ${v.stock} in stock` : ""}
              {v.active ? "" : " (inactive)"}
            </option>
          ))}
        </Select>
      </Field>
      <ScanButton onClick={() => setScanning(true)} label="Scan item" />
      <ScannerDialog
        open={scanning}
        onClose={() => setScanning(false)}
        onCode={onScan}
        title="Scan the item's barcode"
      />
    </div>
  );
}
