"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import {
  pageInfo,
  pageWindow,
  sortItems,
  type PageInfo,
  type SortDir,
  type SortValue,
} from "@/lib/domain/table";
import { cx } from "@/components/ui";

export interface SortState<K extends string> {
  key: K;
  dir: SortDir;
}

export interface Pager extends PageInfo {
  pageSize: number;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
}

export interface TableState<T, K extends string> {
  /** The rows on the current page, sorted. */
  rows: T[];
  /** Every row, sorted (for totals or exports). */
  sorted: T[];
  sort: SortState<K> | null;
  onSort: (key: K) => void;
  /** Sets the order directly, e.g. from a "Sort by" menu. */
  setSort: (sort: SortState<K> | null) => void;
  /** Spread onto each SortTh: `<SortTh {...t.th} sortKey="name" label="Name" />`. */
  th: { sort: SortState<K> | null; onSort: (key: K) => void };
  pager: Pager;
}

export const PAGE_SIZES = [25, 50, 100] as const;

/**
 * Sorting and paging for one table. `resetKey` should change whenever the
 * filters change, so the table goes back to page 1. A header click sorts
 * ascending, then descending, then back to the table's own order.
 */
export function useTable<T, K extends string>(
  items: readonly T[],
  {
    sorters,
    initialSort = null,
    pageSize: initialPageSize = 25,
    resetKey = "",
  }: {
    sorters: Record<K, (row: T) => SortValue>;
    initialSort?: SortState<NoInfer<K>> | null;
    pageSize?: number;
    resetKey?: string;
  },
): TableState<T, K> {
  const [sort, setSort] = useState<SortState<K> | null>(initialSort);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [paging, setPaging] = useState({ key: resetKey, page: 1 });
  const sortKey = sort ? `${sort.key}:${sort.dir}` : "";
  const pageKey = `${resetKey}|${sortKey}|${pageSize}`;
  const requestedPage = paging.key === pageKey ? paging.page : 1;

  const sorted = useMemo(
    () => (sort ? sortItems(items, sorters[sort.key], sort.dir) : [...items]),
    // sorters is a fresh object each render; the key and direction decide the order.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, sortKey],
  );
  const info = pageInfo(sorted.length, pageSize, requestedPage);
  const rows = sorted.slice(info.from === 0 ? 0 : info.from - 1, info.to);

  const onSort = (key: K) =>
    setSort((s) =>
      !s || s.key !== key
        ? { key, dir: "asc" }
        : s.dir === "asc"
          ? { key, dir: "desc" }
          : initialSort && initialSort.key === key
            ? { key, dir: "asc" }
            : initialSort,
    );
  return {
    rows,
    sorted,
    sort,
    onSort,
    setSort,
    th: { sort, onSort },
    pager: {
      ...info,
      pageSize,
      setPage: (page) => setPaging({ key: pageKey, page }),
      setPageSize,
    },
  };
}

/** A column header that sorts its column; announces the order to screen readers. */
export function SortTh<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  align = "left",
  className,
}: {
  label: ReactNode;
  sortKey: K;
  sort: SortState<K> | null;
  onSort: (key: K) => void;
  align?: "left" | "right";
  className?: string;
}) {
  const active = sort?.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
      className={cx(align === "right" && "text-right", "!p-0", className)}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cx(
          "group/sort inline-flex min-h-11 w-full items-center gap-1.5 px-4 py-2 text-[11px] font-semibold tracking-[0.06em] uppercase transition-colors hover:text-fg",
          align === "right" && "flex-row-reverse text-right",
          active ? "text-fg" : "text-faint",
        )}
      >
        <span>{label}</span>
        <Icon
          aria-hidden
          className={cx(
            "size-3.5 shrink-0 transition-opacity",
            active ? "opacity-100" : "opacity-40 group-hover/sort:opacity-80",
          )}
        />
      </button>
    </th>
  );
}

/** "Showing 1–25 of 246", rows per page, and page buttons. Hidden for a single short page. */
export function Pagination({
  pager,
  noun = "rows",
  sizes = PAGE_SIZES,
}: {
  pager: Pager;
  noun?: string;
  sizes?: readonly number[];
}) {
  const sizeId = useId();
  if (pager.total <= sizes[0] && pager.pageCount === 1) return null;
  const pages = pageWindow(pager.page, pager.pageCount);
  const btn =
    "grid min-h-11 min-w-11 place-items-center rounded-lg px-2 text-sm tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <nav
      aria-label="Pages"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-muted"
    >
      <p className="m-0 tabular-nums" aria-live="polite">
        Showing <span className="font-semibold text-fg">{pager.from.toLocaleString("en-US")}</span>–
        <span className="font-semibold text-fg">{pager.to.toLocaleString("en-US")}</span> of{" "}
        <span className="font-semibold text-fg">{pager.total.toLocaleString("en-US")}</span> {noun}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={sizeId} className="flex items-center gap-2">
          Per page
          <select
            id={sizeId}
            value={pager.pageSize}
            onChange={(e) => pager.setPageSize(Number(e.target.value))}
            className="min-h-11 rounded-lg border border-line-strong bg-panel px-2 text-sm text-fg"
          >
            {sizes.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className={cx(btn, "hover:bg-raised")}
            disabled={pager.page <= 1}
            onClick={() => pager.setPage(pager.page - 1)}
            aria-label="Previous page"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          {/* Phones: "2 / 10" between the arrows; wider screens: the page numbers. */}
          <span className="px-2 text-sm whitespace-nowrap text-fg-2 tabular-nums sm:hidden">
            Page {pager.page} of {pager.pageCount}
          </span>
          {pages.map((p, i) =>
            p === "gap" ? (
              <span key={`gap-${i}`} aria-hidden className="hidden px-1 text-faint sm:inline">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                aria-current={p === pager.page ? "page" : undefined}
                aria-label={`Page ${p}`}
                onClick={() => pager.setPage(p)}
                className={cx(
                  btn,
                  "hidden sm:grid",
                  p === pager.page ? "bg-gold font-semibold text-ink" : "text-fg-2 hover:bg-raised",
                )}
              >
                {p}
              </button>
            ),
          )}
          <button
            type="button"
            className={cx(btn, "hover:bg-raised")}
            disabled={pager.page >= pager.pageCount}
            onClick={() => pager.setPage(pager.page + 1)}
            aria-label="Next page"
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </nav>
  );
}
