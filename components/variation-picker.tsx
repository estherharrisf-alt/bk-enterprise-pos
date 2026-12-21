"use client";

import { useId, useState } from "react";
import type { ID } from "@/lib/types";
import type { CatalogueProduct } from "@/lib/data/views";
import { Field, Select } from "@/components/ui";

/** Two linked selects: product, then its size/colour. */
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
  return (
    <div className="grid gap-3 sm:grid-cols-2">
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
    </div>
  );
}
