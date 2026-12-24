/**
 * What a scanned or typed code means. Pure: no camera, no storage.
 *
 * Codes come from three places: the maker's barcode on a tag (EAN-13 / UPC-A /
 * Code 128), a variation's own SKU, or the Code 128 barcode on our receipts,
 * which encodes the receipt number.
 */

export interface CodeVariation {
  id: string;
  sku: string;
  barcode: string;
}

export interface CodeProduct<V extends CodeVariation = CodeVariation> {
  id: string;
  variations: V[];
}

export type CodeMatch<P extends CodeProduct> =
  | { kind: "variation"; product: P; variation: P["variations"][number] }
  | { kind: "receipt"; receiptNo: string }
  | { kind: "unknown"; code: string };

/** Trims, drops spaces and invisible characters a scanner may add, upper-cases letters. */
export function normaliseCode(raw: string): string {
  return raw
    .replace(/[\s\u0000-\u001f\u200b-\u200d\ufeff]/g, "")
    .trim()
    .toUpperCase();
}

const RECEIPT = /^BK-\d{8}-\d{4}$/;

/** UPC-A is EAN-13 with a leading zero: treat "012345678905" and "0012345678905" as one code. */
function sameBarcode(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const digits = /^\d+$/;
  if (!digits.test(a) || !digits.test(b)) return false;
  return a.replace(/^0+/, "") === b.replace(/^0+/, "");
}

/** Finds the variation (by barcode, then SKU) or receipt a code stands for. */
export function matchCode<P extends CodeProduct>(products: P[], raw: string): CodeMatch<P> {
  const code = normaliseCode(raw);
  if (RECEIPT.test(code)) return { kind: "receipt", receiptNo: code };
  for (const product of products)
    for (const variation of product.variations)
      if (sameBarcode(normaliseCode(variation.barcode), code))
        return { kind: "variation", product, variation };
  for (const product of products)
    for (const variation of product.variations)
      if (normaliseCode(variation.sku) === code) return { kind: "variation", product, variation };
  return { kind: "unknown", code };
}

/**
 * A camera sees the same code many times a second. Accept a code unless it is
 * the one accepted last and less than `windowMs` has passed.
 */
export function createRepeatGuard(windowMs = 1500) {
  let last: { code: string; at: number } | null = null;
  return (code: string, now: number): boolean => {
    if (last && last.code === code && now - last.at < windowMs) return false;
    last = { code, at: now };
    return true;
  };
}
