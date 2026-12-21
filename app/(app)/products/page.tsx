"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import type { CatalogueProduct } from "@/lib/data/views";
import { formatMoney } from "@/lib/domain/money";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import {
  Empty,
  ErrorNote,
  LinkButton,
  Loading,
  PageHeader,
  Pill,
  Select,
  TableWrap,
  TextInput,
} from "@/components/ui";

function priceRange(p: CatalogueProduct, cur: "USD" | "LRD") {
  const vals = p.variations.map((v) => (cur === "USD" ? v.priceUsd : v.priceLrd));
  if (vals.length === 0) return "—";
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  return lo === hi ? formatMoney(lo, cur) : `${formatMoney(lo, cur)}–${formatMoney(hi, cur)}`;
}

export default function ProductsPage() {
  const { can } = useAuthed();
  const catalogue = useQuery((r, s) => r.listCatalogue(s), []);
  const categories = useQuery((r) => r.listCategories(), []);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [show, setShow] = useState<"active" | "all" | "inactive">("active");

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (catalogue.data ?? [])
      .filter((p) => cat === "all" || p.categoryId === cat)
      .filter((p) => (show === "all" ? true : show === "active" ? p.active : !p.active))
      .filter(
        (p) =>
          !term ||
          p.name.toLowerCase().includes(term) ||
          p.sku.toLowerCase().includes(term) ||
          p.variations.some((v) => v.sku.toLowerCase().includes(term) || v.barcode.includes(term)),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [catalogue.data, q, cat, show]);

  const error = catalogue.error ?? categories.error;

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-8">
      <PageHeader
        title="Products"
        subtitle="Each size and colour is its own variation, with its own stock and its own USD and LRD price."
        actions={
          can("products.edit") && can("prices.edit") ? (
            <LinkButton href="/products/edit/" variant="gold">
              <Plus className="size-4" aria-hidden />
              New product
            </LinkButton>
          ) : null
        }
      />
      <div className="flex flex-wrap items-end gap-3">
        <label className="relative min-w-[240px] flex-[1_1_320px]">
          <span className="sr-only">Search products</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint"
            aria-hidden
          />
          <TextInput
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, SKU or barcode"
            className="pl-10"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Category
          <Select value={cat} onChange={(e) => setCat(e.target.value)} className="min-w-44">
            <option value="all">All categories</option>
            {(categories.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Show
          <Select
            value={show}
            onChange={(e) => setShow(e.target.value as typeof show)}
            className="min-w-36"
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="all">All</option>
          </Select>
        </label>
      </div>

      {error ? (
        <ErrorNote error={error} onRetry={catalogue.reload} />
      ) : !catalogue.data ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty title="No products match">Try another search or category.</Empty>
      ) : (
        <TableWrap label="Products">
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col">Category</th>
              <th scope="col">SKU</th>
              <th scope="col" className="text-right">
                Variations
              </th>
              <th scope="col" className="text-right">
                In stock
              </th>
              <th scope="col">Price USD</th>
              <th scope="col">Price LRD</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id}>
                <td className="font-semibold">
                  <Link
                    href={`/products/edit/?id=${p.id}`}
                    className="inline-flex min-h-11 items-center text-fg hover:text-gold hover:underline"
                  >
                    {p.name}
                  </Link>
                </td>
                <td className="text-muted">{p.categoryName}</td>
                <td className="whitespace-nowrap text-muted">{p.sku}</td>
                <td className="text-right tabular-nums">{p.variations.length}</td>
                <td className="text-right tabular-nums">{p.totalStock}</td>
                <td className="whitespace-nowrap tabular-nums">{priceRange(p, "USD")}</td>
                <td className="whitespace-nowrap tabular-nums">{priceRange(p, "LRD")}</td>
                <td>
                  {!p.active ? (
                    <Pill>Inactive</Pill>
                  ) : p.outCount > 0 ? (
                    <Pill tone="bad">{p.outCount} out</Pill>
                  ) : p.lowCount > 0 ? (
                    <Pill tone="warn">{p.lowCount} low</Pill>
                  ) : (
                    <Pill tone="ok">In stock</Pill>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <p className="m-0 text-xs text-faint">
        {list.length} of {catalogue.data?.length ?? 0} products · Demo data — products and prices
        are examples only.
      </p>
    </div>
  );
}
