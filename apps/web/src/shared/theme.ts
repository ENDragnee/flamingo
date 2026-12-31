/**
 * The light and dark themes (DEC-0030). The theme is `data-theme` on <html>,
 * which `@waldo/ui`'s tokens and Tailwind's `dark:` variant read. A choice made
 * with the toggle is kept in this browser's `localStorage`; with no choice the
 * device's own setting decides.
 */

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "flamingo-theme";

const DARK_QUERY = "(prefers-color-scheme: dark)";

export function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

/** The saved choice wins; otherwise the device's setting. */
export function resolveTheme(stored: unknown, prefersDark: boolean): Theme {
  if (isTheme(stored)) return stored;
  return prefersDark ? "dark" : "light";
}

/**
 * Runs in <head> while the page is parsed, before first paint, so a dark page
 * never flashes light. Written by hand to match `resolveTheme`; the tests run it.
 */
export const THEME_SCRIPT = `(function(){var t;try{t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})}catch(e){}try{if(t!=="light"&&t!=="dark")t=matchMedia(${JSON.stringify(DARK_QUERY)}).matches?"dark":"light";document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;

/** The same for the guests' pages, which follow the device whatever was chosen (EPIC-08/D22). */
export const DEVICE_THEME_SCRIPT = `(function(){try{document.documentElement.setAttribute("data-theme",matchMedia(${JSON.stringify(DARK_QUERY)}).matches?"dark":"light")}catch(e){}})()`;

/** The last choice made on this page, set only while it could not be saved. */
let unsavedChoice: Theme | null = null;

/**
 * The theme chosen with the toggle: a choice that could not be saved, else the
 * saved one. Null when none was chosen, so the device's setting applies.
 */
export function chosenTheme(): Theme | null {
  if (unsavedChoice) return unsavedChoice;
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(value) ? value : null;
  } catch {
    return null;
  }
}

export function systemPrefersDark(): boolean {
  return window.matchMedia(DARK_QUERY).matches;
}

export function subscribeToSystemTheme(onChange: () => void): () => void {
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** The theme the page shows now. */
export function currentTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

export function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute("data-theme", theme);
}

/** Shows the theme and remembers it in this browser. */
export function chooseTheme(theme: Theme): void {
  applyTheme(theme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
    unsavedChoice = null;
  } catch {
    // Storage blocked or full: the choice lasts until the page is reloaded.
    unsavedChoice = theme;
  }
}

/** Calls `onChange` whenever the page's theme changes, from any source. */
export function subscribeToTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}
