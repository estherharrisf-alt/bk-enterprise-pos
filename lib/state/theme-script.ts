/** Shared by the server layout (inline script) and the client theme module. */
export const THEME_KEY = "bk-perfect-fit/theme";
export const LIGHT_QUERY = "(prefers-color-scheme: light)";

/**
 * Runs in <head> before first paint, so the page never flashes the wrong theme.
 * Kept tiny and dependency-free; mirrors resolve() in theme.ts.
 */
export const THEME_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_KEY}");var t=p==="light"||p==="dark"?p:(matchMedia("${LIGHT_QUERY}").matches?"light":"dark");document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;
