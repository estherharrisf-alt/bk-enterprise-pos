"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { Currency, Minor } from "@/lib/types";
import { formatCompact, formatMoney } from "@/lib/domain/money";
import { cx } from "@/components/ui";

/* Categorical order follows the mock-up; "Other" is a neutral that never takes a hue. */
const SERIES = [
  "var(--color-series-1)",
  "var(--color-series-2)",
  "var(--color-series-3)",
  "var(--color-series-4)",
  "var(--color-series-5)",
];
const OTHER_COLOUR = "var(--color-faint)";

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Round a maximum up to a tidy axis top (1, 2, 2.5, 5 × 10ⁿ). */
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

interface SeriesPoint {
  label: string;
  value: Minor;
  detail?: string;
}

/**
 * One-series area chart with a hover/keyboard crosshair and tooltip.
 * Values are money in `currency` minor units.
 */
export function AreaChart({
  points,
  currency,
  label,
  height = 220,
}: {
  points: SeriesPoint[];
  currency: Currency;
  label: string;
  height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const gradId = useId().replace(/:/g, "");
  const n = points.length;
  const padL = 52;
  const padR = 12;
  const padT = 12;
  const padB = 8;
  const w = Math.max(width, 200);
  const plotW = w - padL - padR;
  const plotH = height - padT - padB;
  const max = niceMax(Math.max(0, ...points.map((p) => p.value)));
  const min = Math.min(0, ...points.map((p) => p.value));
  const span = max - min || 1;
  const x = (i: number) => padL + (n <= 1 ? plotW / 2 : (i * plotW) / (n - 1));
  const y = (v: number) => padT + plotH - ((v - min) * plotH) / span;
  const line = points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const area = `${line} ${x(n - 1).toFixed(1)},${y(0)} ${x(0).toFixed(1)},${y(0)}`;
  const ticks = [0, max / 2, max];
  const xLabels =
    n > 1
      ? [0, Math.round((n - 1) / 4), Math.round((n - 1) / 2), Math.round((3 * (n - 1)) / 4), n - 1]
      : [0];
  const last = n - 1;

  function pick(clientX: number, el: Element) {
    const r = el.getBoundingClientRect();
    const px = clientX - r.left;
    const i = Math.round(((px - padL) / plotW) * (n - 1));
    setActive(Math.max(0, Math.min(n - 1, i)));
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? last) - 1));
    else if (e.key === "ArrowRight") setActive((a) => Math.min(last, (a ?? last - 1) + 1));
    else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(last);
    else if (e.key === "Escape") setActive(null);
    else return;
    e.preventDefault();
  }

  const a = active !== null ? points[active] : null;
  const tipLeft = active !== null ? Math.min(Math.max(x(active), 90), w - 90) : 0;

  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg
          width={w}
          height={height}
          role="img"
          aria-label={label}
          tabIndex={0}
          onKeyDown={onKey}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget)}
          onPointerDown={(e) => pick(e.clientX, e.currentTarget)}
          onPointerLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
          className="block touch-pan-y rounded-md"
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--color-chart-line)" stopOpacity="0.32" />
              <stop offset="1" stopColor="var(--color-chart-line)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={w - padR} y1={y(t)} y2={y(t)} stroke="var(--color-line-soft)" />
              <text
                x={padL - 8}
                y={y(t) + 4}
                textAnchor="end"
                fontSize="11"
                fill="var(--color-faint)"
              >
                {formatCompact(Math.round(t), currency)}
              </text>
            </g>
          ))}
          {n > 1 && (
            <>
              <polygon
                key={`a${area}`}
                points={area}
                fill={`url(#${gradId})`}
                className="animate-fade"
              />
              {/* Keyed by its points so the line draws itself in again when the data changes. */}
              <polyline
                key={`l${line}`}
                className="animate-draw"
                pathLength={1}
                strokeDasharray={1}
                points={line}
                fill="none"
                stroke="var(--color-chart-line)"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </>
          )}
          {active === null && n > 0 && (
            <circle
              cx={x(last)}
              cy={y(points[last].value)}
              r="4.5"
              fill="var(--color-chart-line)"
              stroke="var(--color-panel)"
              strokeWidth="2"
            />
          )}
          {a && active !== null && (
            <g pointerEvents="none">
              <line
                x1={x(active)}
                x2={x(active)}
                y1={padT}
                y2={padT + plotH}
                stroke="var(--color-muted)"
                strokeDasharray="3 3"
              />
              <circle
                cx={x(active)}
                cy={y(a.value)}
                r="5"
                fill="var(--color-chart-line)"
                stroke="var(--color-panel)"
                strokeWidth="2"
              />
            </g>
          )}
        </svg>
      )}
      {a && (
        <div
          role="status"
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs shadow-lg"
          style={{ left: tipLeft }}
        >
          <div className="text-muted">{a.label}</div>
          <div className="text-sm font-semibold text-fg">{formatMoney(a.value, currency)}</div>
          {a.detail && <div className="text-muted">{a.detail}</div>}
        </div>
      )}
      <div
        className="mt-2 flex justify-between text-[11px] text-faint"
        style={{ paddingLeft: padL, paddingRight: padR }}
        aria-hidden
      >
        {xLabels.map((i) => (
          <span key={i}>{points[i]?.label}</span>
        ))}
      </div>
    </div>
  );
}

interface Slice {
  label: string;
  amount: Minor;
  pct: number;
}

/** Donut with a 2px gap between segments, a total in the centre and a legend with shares. */
export function Donut({
  slices,
  currency,
  centreLabel,
  label,
}: {
  slices: Slice[];
  currency: Currency;
  centreLabel: string;
  label: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const total = slices.reduce((a, s) => a + s.amount, 0);
  const colour = (s: Slice, i: number) =>
    s.label === "Other" ? OTHER_COLOUR : SERIES[i % SERIES.length];
  const r = 70;
  const circ = 2 * Math.PI * r;
  const gap = slices.filter((s) => s.amount > 0).length > 1 ? 2 : 0;
  const lens = slices.map((s) => (total > 0 ? (s.amount / total) * circ : 0));
  const arcs = slices.map((s, i) => ({
    s,
    i,
    len: Math.max(0, lens[i] - gap),
    offset: lens.slice(0, i).reduce((a, b) => a + b, 0),
  }));

  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg
        viewBox="0 0 180 180"
        width="150"
        height="150"
        role="img"
        aria-label={label}
        className="shrink-0"
      >
        <circle
          cx="90"
          cy="90"
          r={r}
          fill="none"
          stroke="var(--color-line-soft)"
          strokeWidth="24"
        />
        <g transform="rotate(-90 90 90)" fill="none" strokeWidth="24" className="animate-fade">
          {arcs
            .filter((a) => a.len > 0)
            .map((a) => (
              <circle
                key={a.s.label}
                cx="90"
                cy="90"
                r={r}
                stroke={colour(a.s, a.i)}
                strokeDasharray={`${a.len} ${circ - a.len}`}
                strokeDashoffset={-a.offset}
                opacity={hover && hover !== a.s.label ? 0.35 : 1}
                onPointerEnter={() => setHover(a.s.label)}
                onPointerLeave={() => setHover(null)}
              >
                <title>{`${a.s.label}: ${formatMoney(a.s.amount, currency)} (${a.s.pct}%)`}</title>
              </circle>
            ))}
        </g>
        <text
          x="90"
          y="88"
          textAnchor="middle"
          fill="var(--color-fg)"
          fontSize={formatCompact(total, currency).length > 8 ? 17 : 21}
          fontWeight="700"
        >
          {formatCompact(total, currency)}
        </text>
        <text x="90" y="106" textAnchor="middle" fill="var(--color-faint)" fontSize="11">
          {centreLabel}
        </text>
      </svg>
      <ul className="m-0 flex min-w-[170px] flex-1 list-none flex-col gap-2 p-0 text-[13px]">
        {slices.map((s, i) => (
          <li
            key={s.label}
            onPointerEnter={() => setHover(s.label)}
            onPointerLeave={() => setHover(null)}
            className={cx(
              "flex items-center gap-2 rounded-md",
              hover && hover !== s.label && "opacity-50",
            )}
          >
            <span
              className="size-2.5 shrink-0 rounded-[3px]"
              style={{ background: colour(s, i) }}
              aria-hidden
            />
            <span className="min-w-0 flex-1">{s.label}</span>
            <span className="text-muted tabular-nums">{s.pct}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
