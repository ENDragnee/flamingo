import { useSyncExternalStore } from "react";

/**
 * The page's address for component tests, in place of Next's router, which
 * follows the browser's history calls. Import it in `vi.mock`:
 * `vi.mock("next/navigation", () => import("../testing/address"));`
 */
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};

for (const call of ["pushState", "replaceState"] as const) {
  const original = window.history[call].bind(window.history);
  window.history[call] = (...args) => {
    original(...args);
    tell();
  };
}
window.addEventListener("popstate", tell);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useSearchParams(): URLSearchParams {
  return new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search));
}
