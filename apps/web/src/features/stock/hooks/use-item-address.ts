"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

/** The item's own address, also the low-stock notification's link (EPIC-09/D8, D22). */
export const itemAddress = (id: string): string => `/stock?item=${encodeURIComponent(id)}`;

/** Marks the address of an item that was opened from the list, so the list is the one before it. */
const FROM_LIST = "stockItemFromList";

/**
 * Which item is open, as the address says: Back closes it and a reload keeps
 * it. Next follows the browser's own history calls, so nothing is asked of
 * the server.
 */
export function useItemAddress() {
  const itemId = useSearchParams().get("item") || null;
  // Going back takes a moment, and a second tap would leave the screen.
  const leaving = useRef(false);
  /** The item opened from the list. A live refresh redraws the page, and Next then drops the mark. */
  const fromList = useRef<string | null>(null);
  useEffect(() => {
    if (itemId === null) {
      leaving.current = false;
      fromList.current = null;
      return;
    }
    const state = window.history.state as Record<string, unknown> | null;
    if (state?.[FROM_LIST]) fromList.current = itemId;
  }, [itemId]);
  // Next keeps this screen when it is left, and another may lead back to the item.
  useEffect(
    () => () => {
      fromList.current = null;
    },
    [],
  );
  return {
    itemId,
    openItem: (id: string) => {
      fromList.current = id;
      window.history.pushState({ [FROM_LIST]: true }, "", itemAddress(id));
    },
    closeItem: () => {
      if (leaving.current) return;
      leaving.current = true;
      if (fromList.current === itemId) window.history.back();
      // Opened by a link: what is before it may be another screen.
      else window.history.replaceState(null, "", "/stock");
    },
  };
}
