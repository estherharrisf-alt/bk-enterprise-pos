"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Category } from "@/lib/types";
import type { CatalogueProduct, VariationView } from "@/lib/data/views";
import { formatMoney } from "@/lib/domain/money";
import { Button, Empty, cx } from "@/components/ui";
import { Search } from "lucide-react";

export interface BrowserProps {
  catalogue: CatalogueProduct[];
  categories: Category[];
  /** Units of each variation already in the cart. */
  inCart: Map<string, number>;
  allowOversell: boolean;
  onAdd: (variation: VariationView, product: CatalogueProduct) => void;
}

function Swatch({ hex }: { hex: string }) {
  const light = hex.toUpperCase() === "#FFFFFF" || hex.toUpperCase() === "#E8E4DA";
  return (
    <svg width="14" height="14" aria-hidden className="shrink-0">
      <circle cx="7" cy="7" r="6.5" fill={hex} stroke={light || hex === "#000000" ? "#888" : hex} />
    </svg>
  );
}

function matches(p: CatalogueProduct, q: string) {
  if (!q) return true;
  const s = q.toLowerCase();
  return (
    p.name.toLowerCase().includes(s) ||
    p.sku.toLowerCase().includes(s) ||
    p.variations.some((v) => v.sku.toLowerCase().includes(s) || v.barcode === q)
  );
}

export function ProductBrowser({
  catalogue,
  categories,
  inCart,
  allowOversell,
  onAdd,
}: BrowserProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [colour, setColour] = useState<string | null>(null);
  const [variationId, setVariationId] = useState<string | null>(null);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const products = useMemo(
    () =>
      catalogue
        .filter((p) => p.active && p.variations.some((v) => v.active))
        .filter((p) => category === "all" || p.categoryId === category)
        .filter((p) => matches(p, query.trim())),
    [catalogue, category, query],
  );

  const selected = catalogue.find((p) => p.id === selectedId) ?? null;
  const active = selected?.variations.filter((v) => v.active) ?? [];
  const colours = [...new Map(active.map((v) => [v.colour, v.colourHex])).entries()];
  const currentColour = colour ?? colours[0]?.[0] ?? null;
  const sizes = active.filter((v) => v.colour === currentColour);
  const chosen = sizes.find((v) => v.id === variationId) ?? null;
  const available = (v: VariationView) => v.stock - (inCart.get(v.id) ?? 0);

  function select(p: CatalogueProduct) {
    setSelectedId(p.id);
    const firstInStock = p.variations.find((v) => v.active && v.stock > 0);
    setColour(firstInStock?.colour ?? p.variations[0]?.colour ?? null);
    setVariationId(null);
    requestAnimationFrame(() =>
      pickerRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
    );
  }

  // A scanner types the barcode and presses Enter: add that exact variation.
  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    const q = query.trim();
    if (!q) return;
    for (const p of catalogue) {
      const v = p.variations.find(
        (x) => x.barcode === q || x.sku.toLowerCase() === q.toLowerCase(),
      );
      if (v) {
        e.preventDefault();
        if (!v.active || !p.active)
          setScanNote(`${p.name} · ${v.size} · ${v.colour} is not for sale.`);
        else if (available(v) <= 0 && !allowOversell)
          setScanNote(`${p.name} · ${v.size} · ${v.colour} is out of stock.`);
        else {
          onAdd(v, p);
          setScanNote(`Added ${p.name} · ${v.size} · ${v.colour}.`);
          setQuery("");
        }
        return;
      }
    }
    if (products.length === 1) select(products[0]);
  }

  const chipBase = "min-h-11 rounded-full px-4 text-[13px] transition-colors";

  return (
    <section aria-label="Products" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="pos-search" className="text-xs text-muted">
          Search or scan
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-faint"
            aria-hidden
          />
          <input
            id="pos-search"
            ref={searchRef}
            type="search"
            autoComplete="off"
            placeholder="Scan barcode, or type name or SKU"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setScanNote(null);
            }}
            onKeyDown={onSearchKey}
            className="h-[52px] w-full rounded-[10px] border border-gold bg-panel pr-4 pl-12 text-base text-fg outline-none placeholder:text-faint"
          />
        </div>
        <p aria-live="polite" className="m-0 min-h-4 text-xs text-muted">
          {scanNote}
        </p>
      </div>

      <div role="group" aria-label="Category" className="flex flex-wrap gap-2">
        {[{ id: "all", name: "All" }, ...categories].map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={category === c.id}
            onClick={() => setCategory(c.id)}
            className={cx(
              chipBase,
              category === c.id
                ? "bg-paper font-semibold text-ink"
                : "border border-line-strong text-fg-2 hover:border-fg-2",
            )}
          >
            {c.name}
          </button>
        ))}
      </div>

      {products.length === 0 ? (
        <Empty title="No products match">Try another name, SKU or category.</Empty>
      ) : (
        <ul
          className="m-0 grid max-h-[440px] list-none grid-cols-2 gap-3 overflow-y-auto p-0 pr-1 xl:grid-cols-3"
          aria-label="Product results"
        >
          {products.map((p) => {
            const stock = p.variations
              .filter((v) => v.active)
              .reduce((a, v) => a + Math.max(0, v.stock), 0);
            const out = stock <= 0;
            const on = p.id === selectedId;
            const priceV = p.variations.find((v) => v.active)!;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => select(p)}
                  className={cx(
                    "flex h-full w-full flex-col gap-1 rounded-xl p-4 text-left transition-colors",
                    on
                      ? "border-2 border-gold bg-gold-tint"
                      : "border border-line bg-panel hover:border-line-strong",
                    out && !on && "text-faint",
                  )}
                >
                  <span className="text-[15px] font-semibold">{p.name}</span>
                  {out ? (
                    <span className="text-xs text-warn">Out of stock</span>
                  ) : (
                    <span className="text-xs text-muted">
                      {p.sku} · {p.variations.filter((v) => v.active).length} variations · {stock}{" "}
                      in stock
                    </span>
                  )}
                  <span className={cx("mt-2 text-sm font-semibold", out ? "" : "text-gold")}>
                    {formatMoney(priceV.priceUsd, "USD")} · {formatMoney(priceV.priceLrd, "LRD")}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div ref={pickerRef} className="scroll-mt-4">
        {selected ? (
          <div className="flex flex-col gap-4 rounded-xl border border-line bg-panel p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="m-0 text-lg font-semibold">{selected.name}</h2>
              <span className="text-xs text-muted">
                Pick size and colour · stock shown per option
              </span>
            </div>
            <div className="flex flex-col gap-2">
              <span id="colour-label" className="text-xs tracking-[0.08em] text-muted uppercase">
                Colour
              </span>
              <div role="group" aria-labelledby="colour-label" className="flex flex-wrap gap-2">
                {colours.map(([name, hex]) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={currentColour === name}
                    onClick={() => {
                      setColour(name);
                      setVariationId(null);
                    }}
                    className={cx(
                      "inline-flex min-h-11 items-center gap-2 rounded-lg px-3.5 text-sm",
                      currentColour === name
                        ? "border-2 border-gold bg-gold-tint"
                        : "border border-line-strong hover:border-fg-2",
                    )}
                  >
                    <Swatch hex={hex} />
                    {name}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <span id="size-label" className="text-xs tracking-[0.08em] text-muted uppercase">
                Size ({currentColour})
              </span>
              <div
                role="group"
                aria-labelledby="size-label"
                className="grid grid-cols-3 gap-2 sm:grid-cols-5"
              >
                {sizes.map((v) => {
                  const left = available(v);
                  const none = left <= 0 && !allowOversell;
                  const on = v.id === variationId;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={none}
                      aria-pressed={on}
                      aria-label={`${v.size}, ${left > 0 ? `${left} left` : "none left"}`}
                      onClick={() => setVariationId(v.id)}
                      className={cx(
                        "flex h-14 flex-col items-center justify-center gap-0.5 rounded-lg",
                        on
                          ? "bg-gold text-ink"
                          : none
                            ? "border border-dashed border-line-strong text-faint"
                            : "border border-line-strong hover:border-fg-2",
                      )}
                    >
                      <span className={on ? "font-bold" : "font-semibold"}>{v.size}</span>
                      <span
                        className={cx(
                          "text-[11px]",
                          on
                            ? ""
                            : left <= 0
                              ? ""
                              : v.status === "low" || left <= selected.reorderLevel
                                ? "text-warn"
                                : "text-muted",
                        )}
                      >
                        {left > 0 ? `${left} left` : "None"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <Button
              variant="white"
              size="lg"
              disabled={!chosen}
              onClick={() => {
                if (!chosen) return;
                onAdd(chosen, selected);
                setVariationId(null);
                searchRef.current?.focus();
              }}
            >
              {chosen
                ? `Add ${selected.name} · ${chosen.size} · ${chosen.colour} to cart`
                : "Choose a size to add"}
            </Button>
          </div>
        ) : (
          <p className="m-0 rounded-xl border border-dashed border-line p-5 text-sm text-muted">
            Choose a product to pick its size and colour.
          </p>
        )}
      </div>
    </section>
  );
}
