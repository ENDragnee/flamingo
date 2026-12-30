"use client";

import { useLayoutEffect, useRef, type FocusEvent } from "react";

/**
 * Keeps the keyboard's place in a list whose rows go: when the row with the
 * focus is removed, the focus moves to the control marked `data-dismiss` of
 * the row that took its place, else of the last one, else to the container.
 */
export function useKeptFocus<T extends HTMLElement>() {
  const container = useRef<T>(null);
  const focused = useRef<{ element: Element; row: number } | null>(null);

  // After every draw: the rows may have moved, or gone.
  useLayoutEffect(() => {
    const last = focused.current;
    if (!last || !container.current) return;
    if (last.element.isConnected) {
      last.row = rowOf(container.current, last.element);
      return;
    }
    focused.current = null;
    // They have gone on to something else.
    if (document.activeElement && document.activeElement !== document.body) return;
    const controls = container.current.querySelectorAll<HTMLElement>("[data-dismiss]");
    const next = controls[Math.min(last.row, controls.length - 1)] ?? container.current;
    next.focus({ preventScroll: true });
  });

  return {
    ref: container,
    onFocus: ({ target, currentTarget }: FocusEvent<T>) => {
      focused.current =
        target === currentTarget ? null : { element: target, row: rowOf(currentTarget, target) };
    },
    onBlur: ({ target }: FocusEvent<T>) => {
      // A browser may also say "blur" for an element that is being removed.
      queueMicrotask(() => {
        if (target.isConnected && focused.current?.element === target) focused.current = null;
      });
    },
  };
}

/** The index of the row `element` is in; past the last for a control under the list. */
function rowOf(container: HTMLElement, element: Element): number {
  const row = [...container.querySelectorAll("li")].findIndex((li) => li.contains(element));
  return row === -1 ? Number.MAX_SAFE_INTEGER : row;
}
