"use client";

import { useSyncExternalStore } from "react";
import { LIGHT_QUERY, THEME_KEY } from "./theme-script";

/**
 * Light / dark theme. The choice is a display preference for this device, so it
 * lives in its own localStorage key, separate from the shop's data.
 * "system" follows the device setting and is the default.
 */
export type ThemePref = "light" | "dark" | "system";
export type Theme = "light" | "dark";

const KEY = THEME_KEY;
const QUERY = LIGHT_QUERY;

function readPref(): ThemePref {
  try {
    const p = localStorage.getItem(KEY);
    return p === "light" || p === "dark" ? p : "system";
  } catch {
    return "system";
  }
}

function systemTheme(): Theme {
  return window.matchMedia(QUERY).matches ? "light" : "dark";
}

function resolve(pref: ThemePref): Theme {
  return pref === "system" ? systemTheme() : pref;
}

const listeners = new Set<() => void>();
function emit() {
  for (const l of listeners) l();
}

/** Apply the stored preference to <html>. Safe to call repeatedly. */
export function applyTheme() {
  document.documentElement.setAttribute("data-theme", resolve(readPref()));
}

export function setThemePref(pref: ThemePref) {
  try {
    if (pref === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    // Storage unavailable: still switch for this visit.
  }
  const apply = () => document.documentElement.setAttribute("data-theme", resolve(pref));
  // Cross-fade between themes where the browser can, unless the user prefers less motion.
  if (
    document.startViewTransition &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    document.startViewTransition(apply);
  else apply();
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const mq = window.matchMedia(QUERY);
  const onSystem = () => {
    if (readPref() === "system") applyTheme();
    listener();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) {
      applyTheme();
      listener();
    }
  };
  mq.addEventListener("change", onSystem);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    mq.removeEventListener("change", onSystem);
    window.removeEventListener("storage", onStorage);
  };
}

/** The stored preference; "system" on the server and until hydrated. */
export function useThemePref(): ThemePref {
  return useSyncExternalStore(subscribe, readPref, () => "system");
}

/** The theme actually showing. */
export function useTheme(): Theme {
  return useSyncExternalStore(
    subscribe,
    () => resolve(readPref()),
    () => "dark",
  );
}
