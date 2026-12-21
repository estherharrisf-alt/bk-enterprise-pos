"use client";

import { useId, useMemo, useState } from "react";
import {
  addDays,
  dayKey,
  parseDayKey,
  presetRange,
  rangeLabel,
  type DateRange,
  type RangePreset,
} from "@/lib/domain/time";
import { Segmented, TextInput } from "@/components/ui";

export interface RangeState {
  preset: RangePreset;
  from: string;
  to: string;
}

/** Date range in business time. "Custom" uses two inclusive day inputs. */
export function useDateRange(initial: Exclude<RangePreset, "custom"> = "month") {
  const [state, setState] = useState<RangeState>(() => {
    const r = presetRange(initial, new Date());
    return { preset: initial, from: dayKey(r.from), to: dayKey(addDays(r.to, -1)) };
  });
  const range: DateRange = useMemo(() => {
    if (state.preset !== "custom") return presetRange(state.preset, new Date());
    const from = parseDayKey(state.from);
    const to = addDays(parseDayKey(state.to < state.from ? state.from : state.to), 1);
    return { from, to };
  }, [state]);
  return { state, setState, range };
}

export function DateRangeControl({ state, setState, range }: ReturnType<typeof useDateRange>) {
  const fromId = useId();
  const toId = useId();
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <Segmented
        label="Date range"
        value={state.preset}
        onChange={(preset) => {
          if (preset === "custom") setState((s) => ({ ...s, preset }));
          else {
            const r = presetRange(preset, new Date());
            setState({ preset, from: dayKey(r.from), to: dayKey(addDays(r.to, -1)) });
          }
        }}
        options={[
          { value: "today", label: "Today" },
          { value: "week", label: "Week" },
          { value: "month", label: "This month" },
          { value: "custom", label: "Custom" },
        ]}
      />
      {state.preset === "custom" ? (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
          <label htmlFor={fromId}>From</label>
          <TextInput
            id={fromId}
            type="date"
            value={state.from}
            max={state.to}
            onChange={(e) => e.target.value && setState((s) => ({ ...s, from: e.target.value }))}
            className="w-auto min-h-10 px-3 text-sm"
          />
          <label htmlFor={toId}>to</label>
          <TextInput
            id={toId}
            type="date"
            value={state.to}
            min={state.from}
            onChange={(e) => e.target.value && setState((s) => ({ ...s, to: e.target.value }))}
            className="w-auto min-h-10 px-3 text-sm"
          />
        </div>
      ) : (
        <span className="rounded-[10px] border border-line px-3.5 py-2.5 text-[13px] text-muted">
          {rangeLabel(range)}
        </span>
      )}
    </div>
  );
}
