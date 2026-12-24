/** Sorting and paging for on-screen tables. Pure; the UI hooks wrap these. */

export type SortDir = "asc" | "desc";
export type SortValue = string | number | null | undefined;

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Compares two cell values: numbers numerically, text naturally ("Size 9" < "Size 10"); blanks last. */
export function compareValues(a: SortValue, b: SortValue): number {
  const blankA = a === null || a === undefined || a === "";
  const blankB = b === null || b === undefined || b === "";
  if (blankA || blankB) return blankA === blankB ? 0 : blankA ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return collator.compare(String(a), String(b));
}

/** A stable sort by one accessor; blanks stay last in both directions. */
export function sortItems<T>(items: readonly T[], get: (t: T) => SortValue, dir: SortDir): T[] {
  return items
    .map((item, i) => ({ item, i, v: get(item) }))
    .sort((x, y) => {
      const blankX = x.v === null || x.v === undefined || x.v === "";
      const blankY = y.v === null || y.v === undefined || y.v === "";
      if (blankX !== blankY) return blankX ? 1 : -1;
      const c = compareValues(x.v, y.v);
      return (dir === "asc" ? c : -c) || x.i - y.i;
    })
    .map((x) => x.item);
}

export interface PageInfo {
  page: number;
  pageCount: number;
  /** 1-based index of the first row shown; 0 when there are no rows. */
  from: number;
  to: number;
  total: number;
}

/** Clamps the page into range and returns the slice bounds. */
export function pageInfo(total: number, pageSize: number, page: number): PageInfo {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  const from = total === 0 ? 0 : (p - 1) * pageSize + 1;
  const to = Math.min(total, p * pageSize);
  return { page: p, pageCount, from, to, total };
}

/**
 * Page numbers to show, with "gap" for skipped runs: always the first and last
 * page and a window around the current one, e.g. 1 … 4 5 6 … 12.
 */
export function pageWindow(page: number, pageCount: number, around = 1): (number | "gap")[] {
  const out: (number | "gap")[] = [];
  for (let n = 1; n <= pageCount; n++) {
    const near = Math.abs(n - page) <= around;
    if (n === 1 || n === pageCount || near) out.push(n);
    else if (out[out.length - 1] !== "gap") out.push("gap");
  }
  // A gap standing for a single page is clearer as that page.
  return out.flatMap((x, i) =>
    x === "gap" && typeof out[i - 1] === "number" && typeof out[i + 1] === "number"
      ? (out[i + 1] as number) - (out[i - 1] as number) === 2
        ? [(out[i - 1] as number) + 1]
        : ["gap" as const]
      : [x],
  );
}
