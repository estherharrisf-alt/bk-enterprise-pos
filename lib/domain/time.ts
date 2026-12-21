import type { Timestamp } from "@/lib/types";

/** Business time zone. Africa/Monrovia is UTC+0 all year (no daylight saving). */
export const TIME_ZONE = "Africa/Monrovia";
const OFFSET_MS = 0;

const dateTimeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const dateFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
});
const longDateFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const timeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const shortDayFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  month: "short",
  day: "numeric",
});
const keyFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** "21 Dec 2026 14:05" */
export const formatDateTime = (t: Timestamp) => dateTimeFmt.format(new Date(t)).replace(",", "");
/** "21 Dec 2026" */
export const formatDate = (t: Timestamp) => dateFmt.format(new Date(t));
/** "Mon, 21 Dec 2026" */
export const formatLongDate = (t: Timestamp) => longDateFmt.format(new Date(t));
/** "14:05" */
export const formatTime = (t: Timestamp) => timeFmt.format(new Date(t));
/** "Dec 21" */
export const formatShortDay = (t: Timestamp) => shortDayFmt.format(new Date(t));
/** "2026-12-21" — the business day a timestamp falls on. */
export const dayKey = (t: Timestamp | Date) =>
  keyFmt.format(typeof t === "string" ? new Date(t) : t);

/** Start of the business day containing `t`, as a Date. */
export function startOfDay(t: Date): Date {
  const local = new Date(t.getTime() + OFFSET_MS);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - OFFSET_MS);
}

export function addDays(t: Date, days: number): Date {
  return new Date(t.getTime() + days * 86_400_000);
}

/** Parse "YYYY-MM-DD" as the start of that business day. */
export function parseDayKey(key: string): Date {
  return new Date(Date.parse(`${key}T00:00:00Z`) - OFFSET_MS);
}

export type RangePreset = "today" | "week" | "month" | "custom";

export interface DateRange {
  /** Inclusive. */
  from: Date;
  /** Exclusive. */
  to: Date;
}

/** Ranges are in business time: week starts Monday, month on the 1st. */
export function presetRange(preset: Exclude<RangePreset, "custom">, now: Date): DateRange {
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  if (preset === "today") return { from: today, to: tomorrow };
  if (preset === "week") {
    const local = new Date(today.getTime() + OFFSET_MS);
    const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
    return { from: addDays(today, -dow), to: tomorrow };
  }
  const local = new Date(today.getTime() + OFFSET_MS);
  const first = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - OFFSET_MS);
  return { from: first, to: tomorrow };
}

/** Same-length range immediately before `r`, for "vs last period" comparisons. */
export function previousRange(r: DateRange): DateRange {
  const len = r.to.getTime() - r.from.getTime();
  return { from: new Date(r.from.getTime() - len), to: r.from };
}

export function inRange(t: Timestamp, r: DateRange): boolean {
  const ms = Date.parse(t);
  return ms >= r.from.getTime() && ms < r.to.getTime();
}

export function rangeLabel(r: DateRange): string {
  const last = new Date(r.to.getTime() - 1);
  const a = formatShortDay(r.from.toISOString());
  const b = formatShortDay(last.toISOString());
  const year = dayKey(last).slice(0, 4);
  return a === b ? `${a}, ${year}` : `${a} – ${b}, ${year}`;
}
