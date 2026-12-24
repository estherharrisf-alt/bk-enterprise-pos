"use client";

import { Suspense, useId, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Camera, ImagePlus, Plus, Trash2, Wand2 } from "lucide-react";
import type { ID } from "@/lib/types";
import type { CatalogueProduct } from "@/lib/data/views";
import type { ProductInput } from "@/lib/data/ops";
import { convert, formatMoney, formatRate, parseAmount, toInputValue } from "@/lib/domain/money";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import { ProductPicture } from "@/components/product-art";
import { toProductPhoto } from "@/components/photo";
import { ScanButton, ScannerDialog, type ScanFeedback } from "@/components/scanner/scanner-dialog";
import { matchCode, normaliseCode } from "@/lib/domain/scan";
import {
  Button,
  Dialog,
  ErrorNote,
  Field,
  LinkButton,
  Loading,
  PageHeader,
  Panel,
  PanelTitle,
  Select,
  TextArea,
  TextInput,
  cx,
  errorMessage,
  useToast,
} from "@/components/ui";

interface Row {
  key: string;
  id?: ID;
  size: string;
  colour: string;
  colourHex: string;
  sku: string;
  barcode: string;
  priceUsd: string;
  priceLrd: string;
  active: boolean;
  openingQty: string;
  openingCost: string;
  stock?: number;
  avgCostUsd?: number | null;
}

const COLOUR_HEX: Record<string, string> = {
  black: "#111111",
  white: "#f5f5f5",
  navy: "#1f2a44",
  blue: "#2f5fbf",
  "light blue": "#9cc3e6",
  red: "#c0392b",
  grey: "#8a8a8a",
  gray: "#8a8a8a",
  beige: "#d9c7a3",
  khaki: "#b5a26a",
  brown: "#6b4423",
  tan: "#c19a6b",
  green: "#2e7d4f",
  olive: "#6b7a3a",
  pink: "#e89ab0",
  yellow: "#e8c520",
  orange: "#e07b28",
  purple: "#6d3fa0",
  gold: "#e8b820",
  silver: "#c0c0c0",
};

const hexFor = (colour: string) => COLOUR_HEX[colour.trim().toLowerCase()] ?? "#8a8a8a";

function sizeCode(size: string) {
  const s = size.trim();
  if (/^one size$/i.test(s)) return "OS";
  return s
    .replace(/^(EU|UK|US|Waist)\s*/i, "")
    .replace(/\s+/g, "")
    .toUpperCase();
}

function suggestSku(productSku: string, colour: string, size: string) {
  const c = colour
    .trim()
    .replace(/[^a-z]/gi, "")
    .slice(0, 3)
    .toUpperCase();
  return [productSku.trim().toUpperCase(), c, sizeCode(size)].filter(Boolean).join("-");
}

let rowSeq = 0;
const newKey = () => `row-${++rowSeq}`;

function blankRow(productSku: string, size = "", colour = ""): Row {
  return {
    key: newKey(),
    size,
    colour,
    colourHex: hexFor(colour),
    sku: size && colour ? suggestSku(productSku, colour, size) : "",
    barcode: "",
    priceUsd: "",
    priceLrd: "",
    active: true,
    openingQty: "0",
    openingCost: "",
  };
}

function rowsFrom(p: CatalogueProduct): Row[] {
  return p.variations.map((v) => ({
    key: newKey(),
    id: v.id,
    size: v.size,
    colour: v.colour,
    colourHex: v.colourHex,
    sku: v.sku,
    barcode: v.barcode,
    priceUsd: toInputValue(v.priceUsd, "USD"),
    priceLrd: toInputValue(v.priceLrd, "LRD"),
    active: v.active,
    openingQty: "0",
    openingCost: "",
    stock: v.stock,
    avgCostUsd: v.avgCostUsd,
  }));
}

const cell = "min-h-11 px-2.5 text-sm";

function ProductForm({
  product,
  catalogue,
  initialBarcode,
}: {
  product?: CatalogueProduct;
  catalogue: CatalogueProduct[];
  initialBarcode?: string;
}) {
  const { repo, session, settings, can } = useAuthed();
  const router = useRouter();
  const toast = useToast();
  const categories = useQuery((r) => r.listCategories(), []);
  const ids = {
    name: useId(),
    sku: useId(),
    cat: useId(),
    brand: useId(),
    desc: useId(),
    reorder: useId(),
  };

  const [name, setName] = useState(product?.name ?? "");
  const [sku, setSku] = useState(product?.sku ?? "");
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? "");
  const [brand, setBrand] = useState(product?.brand ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [reorder, setReorder] = useState(String(product?.reorderLevel ?? 2));
  const [active, setActive] = useState(product?.active ?? true);
  /** undefined = unchanged, null = remove, string = new photo. */
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  /** A barcode scanned elsewhere, waiting for the first size and colour row. */
  const [pendingBarcode, setPendingBarcode] = useState(product ? "" : (initialBarcode ?? ""));
  const [scanRow, setScanRow] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>(() => (product ? rowsFrom(product) : []));
  const [gridSizes, setGridSizes] = useState("");
  const [gridColours, setGridColours] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newCat, setNewCat] = useState<string | null>(null);

  const canPrice = can("prices.edit");
  const canCost = can("costs.view");
  const canAddRows = canPrice;

  const effectiveCategory = categoryId || categories.data?.[0]?.id || "";
  const shownPhoto = photo === undefined ? product?.photo : (photo ?? undefined);
  const previewRow =
    rows.find((r) => r.active && r.colour.trim()) ?? rows.find((r) => r.colour.trim());

  const update = (key: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  function addGrid() {
    const sizes = gridSizes
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const colours = gridColours
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!sizes.length || !colours.length) {
      setError("Type at least one size and one colour, separated by commas.");
      return;
    }
    const have = new Set(rows.map((r) => `${r.size.toLowerCase()}|${r.colour.toLowerCase()}`));
    const add: Row[] = [];
    for (const c of colours)
      for (const s of sizes)
        if (!have.has(`${s.toLowerCase()}|${c.toLowerCase()}`)) add.push(blankRow(sku, s, c));
    setRows((rs) => [...rs, ...adoptPending(add)]);
    setGridSizes("");
    setGridColours("");
    setError(null);
  }

  /** Gives a scanned-in barcode to the first new row that has none. */
  function adoptPending(add: Row[]): Row[] {
    if (!pendingBarcode || add.length === 0) return add;
    const i = add.findIndex((r) => !r.barcode);
    if (i < 0) return add;
    setPendingBarcode("");
    return add.map((r, j) => (j === i ? { ...r, barcode: pendingBarcode } : r));
  }

  /** A barcode scanned for one size and colour row. */
  function onRowScan(code: string): ScanFeedback {
    const row = rows.find((r) => r.key === scanRow);
    if (!row) return { tone: "bad", message: "That row is no longer here.", done: true };
    const clean = normaliseCode(code);
    const m = matchCode(catalogue, clean);
    if (m.kind === "receipt")
      return { tone: "warn", message: `${m.receiptNo} is a receipt barcode, not a product's.` };
    if (m.kind === "variation" && m.variation.id !== row.id)
      return {
        tone: "bad",
        message: `${clean} is already on ${m.product.name} · ${m.variation.size} · ${m.variation.colour}.`,
      };
    const twin = rows.find((r) => r.key !== row.key && normaliseCode(r.barcode) === clean);
    if (twin)
      return {
        tone: "bad",
        message: `${clean} is already on ${twin.size} · ${twin.colour} in this product.`,
      };
    update(row.key, { barcode: clean });
    return {
      tone: "ok",
      message: `Barcode ${clean} set for ${row.size} · ${row.colour}. Save to keep it.`,
      done: true,
    };
  }

  function suggestLrd() {
    // USD × today's rate, rounded up to the next L$50: a suggestion the owner can overwrite.
    setRows((rs) =>
      rs.map((r) => {
        const usd = parseAmount(r.priceUsd, "USD");
        if (!usd || r.priceLrd.trim()) return r;
        const lrd = convert(usd, "USD", "LRD", settings.currentRate);
        return { ...r, priceLrd: String(Math.ceil(lrd / 50) * 50) };
      }),
    );
  }

  async function save() {
    setError(null);
    const reorderLevel = Number(reorder);
    const variations: ProductInput["variations"] = [];
    for (const r of rows) {
      const label = `${r.size || "?"} / ${r.colour || "?"}`;
      const priceUsd = parseAmount(r.priceUsd, "USD");
      const priceLrd = parseAmount(r.priceLrd, "LRD");
      if (priceUsd === null || priceLrd === null)
        return setError(`Check the prices for ${label}: USD like 25.00, LRD in whole dollars.`);
      const v: ProductInput["variations"][number] = {
        id: r.id,
        size: r.size,
        colour: r.colour,
        colourHex: r.colourHex,
        sku: r.sku,
        barcode: r.barcode,
        priceUsd,
        priceLrd,
        active: r.active,
      };
      if (!r.id) {
        const qty = Number(r.openingQty || "0");
        if (!Number.isInteger(qty) || qty < 0)
          return setError(`Opening stock for ${label} must be a whole number.`);
        v.openingQty = qty;
        if (qty > 0) {
          const cost = parseAmount(r.openingCost, "USD");
          if (!cost) return setError(`Enter the unit cost in USD for ${label}'s opening stock.`);
          v.openingCostUsd = cost;
        }
      }
      variations.push(v);
    }
    setBusy(true);
    try {
      const id = await repo.saveProduct(session, {
        id: product?.id,
        name,
        sku,
        categoryId: effectiveCategory,
        brand,
        description,
        reorderLevel: Number.isFinite(reorderLevel) ? reorderLevel : -1,
        active,
        photo,
        variations,
      });
      toast.ok(product ? `${name} saved.` : `${name} added to the catalogue.`);
      router.push(`/products/edit/?id=${id}`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoNote(null);
    try {
      setPhoto(await toProductPhoto(file));
      setPhotoNote("New photo ready. Save to keep it.");
    } catch (e) {
      setPhotoNote(errorMessage(e));
    }
  }

  async function addCategory() {
    if (newCat === null) return;
    try {
      await repo.addCategory(session, newCat);
      const list = await repo.listCategories();
      const made = list.find((c) => c.name.toLowerCase() === newCat.trim().toLowerCase());
      if (made) setCategoryId(made.id);
      toast.ok(`Category “${newCat.trim()}” added.`);
      setNewCat(null);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const totalStock = useMemo(() => rows.reduce((a, r) => a + (r.stock ?? 0), 0), [rows]);

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-8">
      <PageHeader
        eyebrow={product ? product.sku : "New product"}
        title={product ? product.name : "Add a product"}
        subtitle={
          product
            ? `${product.categoryName} · ${rows.length} variations · ${totalStock} in stock`
            : "Add the product, then one row per size and colour."
        }
        actions={
          <LinkButton href="/products/" variant="ghost">
            <ArrowLeft className="size-4" aria-hidden />
            All products
          </LinkButton>
        }
      />

      <Panel>
        <PanelTitle>Product details</PanelTitle>
        <div className="grid gap-6 md:grid-cols-[220px_minmax(0,1fr)]">
          <div className="flex flex-col gap-3">
            <ProductPicture
              product={{
                name: name || "Product",
                categoryName: (categories.data ?? []).find((c) => c.id === effectiveCategory)?.name,
                photo: shownPhoto,
              }}
              colour={previewRow?.colourHex}
              colourName={previewRow?.colour}
              alt={
                shownPhoto
                  ? `Photo of ${name || "the product"}`
                  : `Illustration of ${name || "the product"}`
              }
              className="aspect-square w-full"
              rounded="rounded-2xl"
            />
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-line-strong px-3 text-sm font-semibold text-fg transition-colors focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-accent hover:bg-raised">
                <ImagePlus className="size-4" aria-hidden />
                {shownPhoto ? "Change photo" : "Choose photo"}
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    void pickPhoto(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              <label className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-line-strong px-3 text-sm font-semibold text-fg transition-colors focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-accent hover:bg-raised">
                <Camera className="size-4" aria-hidden />
                Take photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={(e) => {
                    void pickPhoto(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              {shownPhoto && (
                <Button
                  variant="ghost"
                  aria-label="Remove photo"
                  onClick={() => {
                    setPhoto(null);
                    setPhotoNote("Photo will be removed when you save.");
                  }}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              )}
            </div>
            <p aria-live="polite" className="m-0 text-xs leading-relaxed text-muted">
              {photoNote ??
                (shownPhoto
                  ? "Photo is stored on this device with the product."
                  : "No photo yet: the picture is a drawing of the product type in its first colour.")}
            </p>
          </div>
          <div className="grid content-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Field label="Name" htmlFor={ids.name}>
              <TextInput id={ids.name} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Product SKU" htmlFor={ids.sku} hint="Short code, e.g. SH-OXF">
              <TextInput
                id={ids.sku}
                value={sku}
                onChange={(e) => setSku(e.target.value.toUpperCase())}
              />
            </Field>
            <Field label="Category" htmlFor={ids.cat}>
              <div className="flex gap-2">
                <Select
                  id={ids.cat}
                  value={effectiveCategory}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  {(categories.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                {can("categories.manage") && (
                  <Button variant="outline" onClick={() => setNewCat("")} aria-label="New category">
                    <Plus className="size-4" aria-hidden />
                  </Button>
                )}
              </div>
            </Field>
            <Field label="Brand (optional)" htmlFor={ids.brand}>
              <TextInput id={ids.brand} value={brand} onChange={(e) => setBrand(e.target.value)} />
            </Field>
            <Field
              label="Reorder level"
              htmlFor={ids.reorder}
              hint="A variation at or below this number shows as low stock."
            >
              <TextInput
                id={ids.reorder}
                inputMode="numeric"
                value={reorder}
                onChange={(e) => setReorder(e.target.value.replace(/\D/g, ""))}
              />
            </Field>
            <div className="flex items-center gap-3 pt-6">
              <input
                id="product-active"
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="size-5 accent-[var(--color-accent)]"
              />
              <label htmlFor="product-active" className="text-sm">
                Active — show on the sell screen
              </label>
            </div>
            <Field
              label="Description (optional)"
              htmlFor={ids.desc}
              className="sm:col-span-2 xl:col-span-3"
            >
              <TextArea
                id={ids.desc}
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
          </div>
        </div>
      </Panel>

      <Panel>
        <PanelTitle
          action={
            canPrice && (
              <Button variant="outline" size="sm" onClick={suggestLrd}>
                <Wand2 className="size-4" aria-hidden />
                Fill empty LRD prices at {formatRate(settings.currentRate)}
              </Button>
            )
          }
        >
          Sizes, colours and prices
        </PanelTitle>
        {pendingBarcode && (
          <p className="mt-0 mb-4 rounded-lg bg-gold-tint px-3 py-2 text-sm text-fg-2">
            Scanned barcode <strong className="font-mono">{pendingBarcode}</strong> will go on the
            first size and colour you add.
          </p>
        )}
        {!canPrice && (
          <p className="mt-0 mb-4 text-sm text-muted">
            Prices are set by the owner or a manager. You can update names, barcodes and reorder
            levels.
          </p>
        )}
        {canAddRows && (
          <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-dashed border-line p-4">
            <Field label="Sizes" htmlFor="grid-sizes" className="flex-[1_1_200px]">
              <TextInput
                id="grid-sizes"
                placeholder="S, M, L, XL"
                value={gridSizes}
                onChange={(e) => setGridSizes(e.target.value)}
              />
            </Field>
            <Field label="Colours" htmlFor="grid-colours" className="flex-[1_1_200px]">
              <TextInput
                id="grid-colours"
                placeholder="Black, White"
                value={gridColours}
                onChange={(e) => setGridColours(e.target.value)}
              />
            </Field>
            <Button variant="outline-accent" onClick={addGrid}>
              Add every size × colour
            </Button>
            <Button
              variant="ghost"
              onClick={() => setRows((rs) => [...rs, ...adoptPending([blankRow(sku)])])}
            >
              <Plus className="size-4" aria-hidden />
              One row
            </Button>
          </div>
        )}
        {rows.length === 0 ? (
          <p className="m-0 text-sm text-muted">No variations yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line-soft">
            <table className="w-full min-w-[1120px] text-left text-sm [&_td]:border-b [&_td]:border-line-soft [&_td]:px-2 [&_td]:py-2 [&_th]:bg-panel-2 [&_th]:px-2 [&_th]:py-2.5 [&_th]:text-[11px] [&_th]:font-semibold [&_th]:tracking-[0.06em] [&_th]:text-faint [&_th]:uppercase">
              <thead>
                <tr>
                  <th scope="col">Size</th>
                  <th scope="col">Colour</th>
                  <th scope="col">Swatch</th>
                  <th scope="col">SKU</th>
                  <th scope="col">Barcode</th>
                  <th scope="col">Price USD</th>
                  <th scope="col">Price LRD</th>
                  <th scope="col">Stock</th>
                  {canCost && <th scope="col">Unit cost USD</th>}
                  <th scope="col">Active</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const label = `${r.size || "new"} ${r.colour}`.trim();
                  const isNew = !r.id;
                  return (
                    <tr key={r.key}>
                      <td className="whitespace-nowrap">
                        {isNew ? (
                          <TextInput
                            aria-label={`Size for ${label}`}
                            value={r.size}
                            className={cx(cell, "w-24")}
                            onChange={(e) =>
                              update(r.key, {
                                size: e.target.value,
                                sku: suggestSku(sku, r.colour, e.target.value),
                              })
                            }
                          />
                        ) : (
                          <span className="font-semibold text-fg">{r.size}</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap">
                        {isNew ? (
                          <TextInput
                            aria-label={`Colour for ${label}`}
                            value={r.colour}
                            className={cx(cell, "w-32")}
                            onChange={(e) =>
                              update(r.key, {
                                colour: e.target.value,
                                colourHex: hexFor(e.target.value),
                                sku: suggestSku(sku, e.target.value, r.size),
                              })
                            }
                          />
                        ) : (
                          <span>{r.colour}</span>
                        )}
                      </td>
                      <td>
                        <input
                          type="color"
                          aria-label={`Swatch colour for ${label}`}
                          value={r.colourHex}
                          onChange={(e) => update(r.key, { colourHex: e.target.value })}
                          className="h-10 w-12 cursor-pointer rounded-md border border-line-strong bg-panel"
                        />
                      </td>
                      <td>
                        <TextInput
                          aria-label={`SKU for ${label}`}
                          value={r.sku}
                          className={cx(cell, "w-44")}
                          onChange={(e) => update(r.key, { sku: e.target.value.toUpperCase() })}
                        />
                      </td>
                      <td>
                        <span className="flex items-center gap-1.5">
                          <TextInput
                            aria-label={`Barcode for ${label}`}
                            value={r.barcode}
                            placeholder="Scan or leave blank"
                            className={cx(cell, "w-40")}
                            onChange={(e) => update(r.key, { barcode: e.target.value.trim() })}
                          />
                          <ScanButton
                            compact
                            label={`Scan barcode for ${label}`}
                            onClick={() => setScanRow(r.key)}
                          />
                        </span>
                      </td>
                      <td>
                        <TextInput
                          aria-label={`USD price for ${label}`}
                          inputMode="decimal"
                          value={r.priceUsd}
                          disabled={!canPrice}
                          placeholder="0.00"
                          className={cx(cell, "w-24 text-right")}
                          onChange={(e) => update(r.key, { priceUsd: e.target.value })}
                        />
                      </td>
                      <td>
                        <TextInput
                          aria-label={`LRD price for ${label}`}
                          inputMode="numeric"
                          value={r.priceLrd}
                          disabled={!canPrice}
                          placeholder="0"
                          className={cx(cell, "w-24 text-right")}
                          onChange={(e) => update(r.key, { priceLrd: e.target.value })}
                        />
                      </td>
                      <td className="whitespace-nowrap">
                        {isNew ? (
                          canCost ? (
                            <TextInput
                              aria-label={`Opening stock for ${label}`}
                              inputMode="numeric"
                              value={r.openingQty}
                              className={cx(cell, "w-20 text-right")}
                              onChange={(e) =>
                                update(r.key, { openingQty: e.target.value.replace(/\D/g, "") })
                              }
                            />
                          ) : (
                            <span className="text-faint">0</span>
                          )
                        ) : (
                          <span className="tabular-nums">{r.stock}</span>
                        )}
                      </td>
                      {canCost && (
                        <td className="whitespace-nowrap">
                          {isNew ? (
                            <TextInput
                              aria-label={`Opening unit cost in USD for ${label}`}
                              inputMode="decimal"
                              value={r.openingCost}
                              placeholder="0.00"
                              disabled={!Number(r.openingQty)}
                              className={cx(cell, "w-24 text-right")}
                              onChange={(e) => update(r.key, { openingCost: e.target.value })}
                            />
                          ) : (
                            <span className="tabular-nums text-muted">
                              {r.avgCostUsd != null ? formatMoney(r.avgCostUsd, "USD") : "—"}
                            </span>
                          )}
                        </td>
                      )}
                      <td>
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            aria-label={`${label} active`}
                            checked={r.active}
                            onChange={(e) => update(r.key, { active: e.target.checked })}
                            className="size-5 accent-[var(--color-accent)]"
                          />
                          {isNew && (
                            <button
                              type="button"
                              onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                              className="min-h-11 rounded-md px-2 text-xs text-muted hover:text-bad"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 mb-0 text-xs text-faint">
          Stock is never typed in here after the first save — use Stock adjustments or receive a
          purchase so every change is in the ledger. Unit cost is the weighted average.
        </p>
      </Panel>

      {error && <ErrorNote error={error} />}
      <div className="flex flex-wrap justify-end gap-3">
        <LinkButton href="/products/" variant="outline">
          Cancel
        </LinkButton>
        <Button variant="gold" size="lg" busy={busy} onClick={save}>
          {product ? "Save changes" : "Add product"}
        </Button>
      </div>

      <ScannerDialog
        open={scanRow !== null}
        onClose={() => setScanRow(null)}
        onCode={onRowScan}
        title="Scan the barcode on the tag"
      />
      <Dialog
        open={newCat !== null}
        onClose={() => setNewCat(null)}
        title="New category"
        footer={
          <>
            <Button variant="outline" onClick={() => setNewCat(null)}>
              Cancel
            </Button>
            <Button variant="gold" onClick={addCategory}>
              Add category
            </Button>
          </>
        }
      >
        <Field label="Category name" htmlFor="new-cat">
          <TextInput
            id="new-cat"
            autoFocus
            value={newCat ?? ""}
            onChange={(e) => setNewCat(e.target.value)}
          />
        </Field>
      </Dialog>
    </div>
  );
}

function ProductEdit() {
  const params = useSearchParams();
  const id = params.get("id");
  const { can } = useAuthed();
  const catalogue = useQuery((r, s) => r.listCatalogue(s), []);
  if (!can("products.edit"))
    return (
      <div className="p-8">
        <ErrorNote error="Your role can view products but not change them." />
      </div>
    );
  if (catalogue.error) return <ErrorNote error={catalogue.error} onRetry={catalogue.reload} />;
  if (!catalogue.data) return <Loading />;
  const product = id ? catalogue.data.find((p) => p.id === id) : undefined;
  if (id && !product)
    return (
      <div className="flex flex-col gap-4 p-8">
        <ErrorNote error="That product was not found. It may have been removed by a demo reset." />
        <LinkButton href="/products/" variant="outline" className="self-start">
          Back to products
        </LinkButton>
      </div>
    );
  if (!id && !can("prices.edit"))
    return (
      <div className="p-8">
        <ErrorNote error="New products need prices, which only the owner or a manager can set." />
      </div>
    );
  // Re-mount the form when switching products or after a save, so it starts from stored values.
  return (
    <ProductForm
      key={`${id ?? "new"}-${product?.updatedAt ?? ""}`}
      product={product}
      catalogue={catalogue.data}
      initialBarcode={id ? undefined : (params.get("barcode") ?? undefined)}
    />
  );
}

export default function ProductEditPage() {
  return (
    <Suspense fallback={<Loading />}>
      <ProductEdit />
    </Suspense>
  );
}
