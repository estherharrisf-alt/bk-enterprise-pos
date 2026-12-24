"use client";

import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { applyTheme, setThemePref, useThemePref, type ThemePref } from "@/lib/state/theme";
import { cx } from "@/components/ui";

const OPTIONS: { value: ThemePref; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Match device", icon: Monitor },
];

/**
 * Light / Dark / Match device, as a radio group (arrow keys move the choice).
 * Icon-only to stay compact; each option has an accessible name and a tooltip.
 */
export function ThemeToggle({ className, showLabel }: { className?: string; showLabel?: boolean }) {
  const pref = useThemePref();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  // React's dev-mode remount clears attributes on <html>; put the theme back before paint.
  useLayoutEffect(() => {
    applyTheme();
  }, []);

  const choose = (i: number) => {
    const next = OPTIONS[(i + OPTIONS.length) % OPTIONS.length];
    setThemePref(next.value);
    refs.current[OPTIONS.indexOf(next)]?.focus();
  };

  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      choose(i + 1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      choose(i - 1);
    }
  };

  return (
    <div className={cx("flex items-center justify-between gap-3", className)}>
      {showLabel && (
        <span id="theme-label" className="text-xs font-medium text-muted">
          Theme
        </span>
      )}
      <div
        role="radiogroup"
        aria-label={showLabel ? undefined : "Theme"}
        aria-labelledby={showLabel ? "theme-label" : undefined}
        className="inline-flex rounded-full border border-line bg-canvas-2 p-0.5"
      >
        {OPTIONS.map((o, i) => {
          const on = pref === o.value;
          const Icon = o.icon;
          return (
            <button
              key={o.value}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={o.label}
              title={o.label}
              tabIndex={on ? 0 : -1}
              onClick={() => setThemePref(o.value)}
              onKeyDown={(e) => onKey(e, i)}
              className={cx(
                "grid size-11 place-items-center rounded-full transition-colors",
                on
                  ? "bg-panel text-fg shadow-[0_1px_2px_rgb(0_0_0/0.25)] ring-1 ring-line"
                  : "text-faint hover:text-fg",
              )}
            >
              <Icon className="size-[18px]" aria-hidden />
            </button>
          );
        })}
      </div>
    </div>
  );
}
