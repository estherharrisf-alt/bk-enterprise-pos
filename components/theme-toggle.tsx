"use client";

import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { applyTheme, setThemePref, useThemePref, type ThemePref } from "@/lib/state/theme";
import { cx } from "@/components/ui";

const OPTIONS: { value: ThemePref; label: string; extra?: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Auto", extra: " (match device)", icon: Monitor },
];

/**
 * Light / Dark / Auto, as a radio group (arrow keys move the choice).
 * `labels` shows the words beside the icons and fills the width (sidebar);
 * without it the group is a compact row of icons (sign-in screen).
 */
export function ThemeToggle({ className, labels }: { className?: string; labels?: boolean }) {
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
    <div
      role="radiogroup"
      aria-label="Theme"
      className={cx(
        "rounded-xl border border-line-soft bg-canvas-2 p-1",
        labels ? "grid grid-cols-3 gap-1" : "inline-flex gap-1",
        className,
      )}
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
            aria-label={labels ? undefined : `${o.label}${o.extra ?? ""}`}
            title={`${o.label}${o.extra ?? ""}`}
            tabIndex={on ? 0 : -1}
            onClick={() => setThemePref(o.value)}
            onKeyDown={(e) => onKey(e, i)}
            className={cx(
              "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors",
              labels ? "px-2" : "w-11",
              on
                ? "bg-panel text-fg shadow-[0_1px_2px_rgb(0_0_0/0.12)] ring-1 ring-line-soft"
                : "text-muted hover:text-fg",
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            {labels && (
              <span>
                {o.label}
                {o.extra && <span className="sr-only">{o.extra}</span>}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
