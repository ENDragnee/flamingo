"use client";

import type { NotificationView } from "@waldo/contracts";
import { useState } from "react";

/**
 * The notifications to read out: those that came last, once the first read
 * is in, for as long as they are in the inbox. What was there when the page
 * opened is not read out.
 */
export function useAnnounced(inbox: readonly NotificationView[] | undefined) {
  const [seen, setSeen] = useState<{
    inbox: readonly NotificationView[];
    ids: ReadonlySet<string>;
    fresh: readonly NotificationView[];
  } | null>(null);

  if (inbox && inbox !== seen?.inbox) {
    const added = seen ? inbox.filter(({ id }) => !seen.ids.has(id)) : [];
    setSeen({
      inbox,
      ids: new Set([...(seen?.ids ?? []), ...inbox.map(({ id }) => id)]),
      fresh: added.length > 0 ? added : (seen?.fresh ?? []),
    });
  }
  return (seen?.fresh ?? []).filter(({ id }) => inbox?.some((one) => one.id === id));
}
