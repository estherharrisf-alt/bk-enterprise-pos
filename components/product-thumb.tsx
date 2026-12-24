"use client";

import { useMemo } from "react";
import type { CatalogueProduct, VariationView } from "@/lib/data/views";
import { useQuery } from "@/lib/state/app-state";
import { ProductPicture } from "@/components/product-art";
import { cx } from "@/components/ui";

export interface CatalogueIndex {
  product: (id: string) => CatalogueProduct | undefined;
  variation: (id: string) => { product: CatalogueProduct; variation: VariationView } | undefined;
}

/** One catalogue read per screen, for drawing small product pictures in lists. */
export function useCatalogueIndex(): CatalogueIndex {
  const q = useQuery((r, s) => r.listCatalogue(s), []);
  return useMemo(() => {
    const products = new Map<string, CatalogueProduct>();
    const variations = new Map<string, { product: CatalogueProduct; variation: VariationView }>();
    for (const p of q.data ?? []) {
      products.set(p.id, p);
      for (const v of p.variations) variations.set(v.id, { product: p, variation: v });
    }
    return { product: (id) => products.get(id), variation: (id) => variations.get(id) };
  }, [q.data]);
}

/**
 * A small product picture for a list row. Give a variationId, or a productId with
 * an optional colour name. Draws nothing until the catalogue has loaded.
 */
export function Thumb({
  index,
  variationId,
  productId,
  colour,
  className = "size-10",
}: {
  index: CatalogueIndex;
  variationId?: string;
  productId?: string;
  colour?: string;
  className?: string;
}) {
  const hit = variationId ? index.variation(variationId) : undefined;
  const product = hit?.product ?? (productId ? index.product(productId) : undefined);
  if (!product) return <span aria-hidden className={cx("shrink-0", className)} />;
  const v =
    hit?.variation ??
    product.variations.find((x) => x.colour === colour) ??
    product.variations.find((x) => x.active) ??
    product.variations[0];
  return (
    <ProductPicture
      product={product}
      colour={v?.colourHex}
      colourName={v?.colour}
      className={className}
      rounded="rounded-lg"
    />
  );
}
