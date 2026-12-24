"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { LayoutGrid, List, Plus, Search } from "lucide-react";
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
  cx,
} from "@/components/ui";
import { ProductPicture } from "@/components/product-art";
import { ScanButton, ScannerDialog, type ScanFeedback } from "@/components/scanner/scanner-dialog";
import { matchCode } from "@/lib/domain/scan";
import { Pagination, SortTh, useTable } from "@/components/table-tools";
import { useRouter } from "next/navigation";

function priceRange(p: CatalogueProduct, cur: "USD" | "LRD") {
  const vals = p.variations.map((v) => (cur === "USD" ? v.priceUsd : v.priceLrd));
  if (vals.length === 0) return "—";
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  return lo === hi ? formatMoney(lo, cur) : `${formatMoney(lo, cur)}–${formatMoney(hi, cur)}`;
}

/** The colour to picture a product in: its best-stocked active colour. */
function leadColour(p: CatalogueProduct) {
  const active = p.variations.filter((v) => v.active);
  const pool = active.length ? active : p.variations;
  const byColour = new Map<string, { hex: string; stock: number }>();
  for (const v of pool) {
    const c = byColour.get(v.colour) ?? { hex: v.colourHex, stock: 0 };
    c.stock += v.stock;
    byColour.set(v.colour, c);
  }
  let best: { name: string; hex: string; stock: number } | undefined;
  for (const [name, c] of byColour) if (!best || c.stock > best.stock) best = { name, ...c };
  return best ?? { name: "", hex: "#8a8a8a", stock: 0 };
}

function colours(p: CatalogueProduct) {
  const seen = new Map<string, string>();
  for (const v of p.variations)
    if (v.active && !seen.has(v.colour)) seen.set(v.colour, v.colourHex);
  return [...seen].map(([name, hex]) => ({ name, hex }));
}

function sizeCount(p: CatalogueProduct) {
  return new Set(p.variations.filter((v) => v.active).map((v) => v.size)).size;
}

function StatusPill({ p }: { p: CatalogueProduct }) {
  if (!p.active) return <Pill>Inactive</Pill>;
  if (p.outCount > 0) return <Pill tone="bad">{p.outCount} out</Pill>;
  if (p.lowCount > 0) return <Pill tone="warn">{p.lowCount} low</Pill>;
  return <Pill tone="ok">In stock</Pill>;
}

function Swatches({ list }: { list: { name: string; hex: string }[] }) {
  if (list.length === 0) return null;
  return (
    <span
      className="flex items-center -space-x-1"
      role="img"
      aria-label={`Colours: ${list.map((c) => c.name).join(", ")}`}
    >
      {list.slice(0, 5).map((c) => (
        <span
          key={c.name}
          title={c.name}
          className="size-4 rounded-full ring-2 ring-panel shadow-[inset_0_0_0_1px_rgb(0_0_0/0.18)]"
          style={{ background: c.hex }}
        />
      ))}
      {list.length > 5 && <span className="pl-2 text-xs text-faint">+{list.length - 5}</span>}
    </span>
  );
}

function ProductCard({ p, editable }: { p: CatalogueProduct; editable: boolean }) {
  const lead = leadColour(p);
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-line-soft bg-panel shadow-card transition-[box-shadow,transform] duration-200 focus-within:shadow-card-hover hover:-translate-y-0.5 hover:shadow-card-hover">
      <div className="relative">
        <ProductPicture
          product={p}
          colour={lead.hex}
          colourName={lead.name}
          rounded="rounded-none"
          className="aspect-[4/3] w-full transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transition-none"
        />
        <div className="absolute top-3 left-3">
          <StatusPill p={p} />
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="min-w-0">
          <h2 className="m-0 text-[15px] leading-snug font-semibold">
            {editable ? (
              <Link
                href={`/products/edit/?id=${p.id}`}
                className="text-fg no-underline after:absolute after:inset-0 after:content-[''] hover:text-fg focus-visible:outline-none"
              >
                {p.name}
              </Link>
            ) : (
              p.name
            )}
          </h2>
          <p className="m-0 mt-0.5 truncate text-xs text-muted">
            {p.categoryName} · {p.sku}
          </p>
        </div>
        <div className="flex items-baseline gap-2 tabular-nums">
          <span className="text-lg font-bold">{priceRange(p, "USD")}</span>
          <span className="text-sm text-muted">{priceRange(p, "LRD")}</span>
        </div>
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-line-soft pt-3 text-xs text-muted">
          <Swatches list={colours(p)} />
          <span className="tabular-nums">
            {sizeCount(p)} {sizeCount(p) === 1 ? "size" : "sizes"} · {p.totalStock} in stock
          </span>
        </div>
      </div>
    </article>
  );
}

export default function ProductsPage() {
  const { can } = useAuthed();
  const catalogue = useQuery((r, s) => r.listCatalogue(s), []);
  const categories = useQuery((r) => r.listCategories(), []);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [show, setShow] = useState<"active" | "all" | "inactive">("active");
  const [view, setView] = useState<"cards" | "list">("cards");
  const [scanning, setScanning] = useState(false);
  const router = useRouter();

  function onScan(code: string): ScanFeedback {
    const m = matchCode(catalogue.data ?? [], code);
    if (m.kind === "variation") {
      const label = `${m.product.name} · ${m.variation.size} · ${m.variation.colour}`;
      if (can("products.edit")) router.push(`/products/edit/?id=${m.product.id}`);
      else {
        setCat("all");
        setShow("all");
        setQ(code);
      }
      return { tone: "ok", message: `Found ${label}.`, done: true };
    }
    if (m.kind === "receipt")
      return { tone: "warn", message: `${m.receiptNo} is a receipt, not a product.` };
    return {
      tone: "bad",
      message: `${m.code} is not in the catalogue.`,
      action:
        can("products.edit") && can("prices.edit")
          ? {
              label: "Create a product with this barcode",
              onClick: () => router.push(`/products/edit/?barcode=${encodeURIComponent(m.code)}`),
            }
          : undefined,
    };
  }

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

  const lowest = (p: CatalogueProduct, cur: "USD" | "LRD") =>
    p.variations.length
      ? Math.min(...p.variations.map((v) => (cur === "USD" ? v.priceUsd : v.priceLrd)))
      : null;
  const t = useTable(list, {
    sorters: {
      name: (p) => p.name,
      category: (p) => p.categoryName,
      sku: (p) => p.sku,
      variations: (p) => p.variations.length,
      stock: (p) => p.totalStock,
      usd: (p) => lowest(p, "USD"),
      lrd: (p) => lowest(p, "LRD"),
      status: (p) => (!p.active ? 3 : p.outCount > 0 ? 0 : p.lowCount > 0 ? 1 : 2),
    },
    pageSize: 24,
    resetKey: `${q}|${cat}|${show}`,
  });
  const SORT_OPTIONS = [
    ["", "Name (A–Z)"],
    ["usd:asc", "Price: low to high"],
    ["usd:desc", "Price: high to low"],
    ["stock:asc", "Stock: lowest first"],
    ["stock:desc", "Stock: highest first"],
    ["status:asc", "Needs attention first"],
  ] as const;
  const sortValue = t.sort ? `${t.sort.key}:${t.sort.dir}` : "";

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of catalogue.data ?? []) {
      if (show === "active" ? !p.active : show === "inactive" ? p.active : false) continue;
      m.set(p.categoryId, (m.get(p.categoryId) ?? 0) + 1);
    }
    return m;
  }, [catalogue.data, show]);
  const totalShown = [...counts.values()].reduce((a, b) => a + b, 0);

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
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-[240px] flex-[1_1_320px]">
          <span className="sr-only">Search products</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint"
            aria-hidden
          />
          <TextInput
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, SKU or barcode"
            className="pl-10"
          />
        </label>
        <ScanButton onClick={() => setScanning(true)} label="Scan" />
        <label className="flex items-center gap-2 text-sm text-muted">
          Sort by
          <Select
            value={SORT_OPTIONS.some(([v]) => v === sortValue) ? sortValue : "custom"}
            onChange={(e) => {
              const [key, dir] = e.target.value.split(":");
              t.setSort(key ? { key: key as "name", dir: dir as "asc" | "desc" } : null);
            }}
            className="min-w-44"
          >
            {SORT_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
            {!SORT_OPTIONS.some(([v]) => v === sortValue) && (
              <option value="custom" disabled>
                Column order
              </option>
            )}
          </Select>
        </label>
        <label className="flex items-center gap-2 text-sm text-muted">
          Show
          <Select
            value={show}
            onChange={(e) => setShow(e.target.value as typeof show)}
            className="min-w-32"
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="all">All</option>
          </Select>
        </label>
        <div
          role="group"
          aria-label="Layout"
          className="inline-flex rounded-[10px] border border-line bg-panel p-0.5"
        >
          {(
            [
              ["cards", "Cards", LayoutGrid],
              ["list", "List", List],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className={cx(
                "inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm",
                view === value ? "bg-gold font-semibold text-ink" : "text-muted hover:text-fg",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <div role="group" aria-label="Category" className="flex w-max gap-2">
          {[
            { id: "all", name: "All", n: totalShown },
            ...(categories.data ?? []).map((c) => ({
              id: c.id,
              name: c.name,
              n: counts.get(c.id) ?? 0,
            })),
          ].map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={cat === c.id}
              onClick={() => setCat(c.id)}
              className={cx(
                "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm whitespace-nowrap transition-colors",
                cat === c.id
                  ? "border-transparent bg-fg font-semibold text-canvas"
                  : "border-line bg-panel text-fg-2 hover:border-line-strong",
              )}
            >
              {c.name}
              <span
                className={cx(
                  "rounded-full px-1.5 text-xs tabular-nums",
                  cat === c.id ? "bg-canvas/20 text-canvas" : "bg-canvas-2 text-muted",
                )}
              >
                {c.n}
              </span>
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <ErrorNote error={error} onRetry={catalogue.reload} />
      ) : !catalogue.data ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty title="No products match">Try another search or category.</Empty>
      ) : view === "cards" ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
          {t.rows.map((p) => (
            <ProductCard key={p.id} p={p} editable={can("products.edit")} />
          ))}
        </div>
      ) : (
        <TableWrap label="Products">
          <thead>
            <tr>
              <SortTh label="Product" sortKey="name" {...t.th} />
              <SortTh label="Category" sortKey="category" {...t.th} />
              <SortTh label="SKU" sortKey="sku" {...t.th} />
              <SortTh label="Variations" sortKey="variations" align="right" {...t.th} />
              <SortTh label="In stock" sortKey="stock" align="right" {...t.th} />
              <SortTh label="Price USD" sortKey="usd" {...t.th} />
              <SortTh label="Price LRD" sortKey="lrd" {...t.th} />
              <SortTh label="Status" sortKey="status" {...t.th} />
            </tr>
          </thead>
          <tbody>
            {t.rows.map((p) => (
              <tr key={p.id}>
                <td className="font-semibold">
                  <span className="flex items-center gap-3">
                    <ProductPicture
                      product={p}
                      colour={leadColour(p).hex}
                      colourName={leadColour(p).name}
                      className="size-11"
                      rounded="rounded-lg"
                    />
                    {can("products.edit") ? (
                      <Link
                        href={`/products/edit/?id=${p.id}`}
                        className="inline-flex min-h-11 items-center text-fg hover:text-accent hover:underline"
                      >
                        {p.name}
                      </Link>
                    ) : (
                      p.name
                    )}
                  </span>
                </td>
                <td className="text-muted">{p.categoryName}</td>
                <td className="whitespace-nowrap text-muted">{p.sku}</td>
                <td className="text-right tabular-nums">{p.variations.length}</td>
                <td className="text-right tabular-nums">{p.totalStock}</td>
                <td className="whitespace-nowrap tabular-nums">{priceRange(p, "USD")}</td>
                <td className="whitespace-nowrap tabular-nums">{priceRange(p, "LRD")}</td>
                <td>
                  <StatusPill p={p} />
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <Pagination pager={t.pager} noun="products" sizes={[24, 48, 96]} />
      <ScannerDialog
        open={scanning}
        onClose={() => setScanning(false)}
        onCode={onScan}
        title="Find a product by barcode"
      />
      <p className="m-0 text-xs text-faint">
        {list.length} of {catalogue.data?.length ?? 0} products · Demo data — products and prices
        are examples only.
      </p>
    </div>
  );
}
