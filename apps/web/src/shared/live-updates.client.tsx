"use client";

import type { RealtimeTopic } from "@waldo/contracts";
import { useLiveRefresh } from "./live-refresh.client";

/**
 * Live updates for the staff frame (FEATURE-0106, tasks 6.3 and 6.4): listens
 * on the signed-in person's topics and refreshes the open screen on a signal,
 * and says so while the connection is lost. The notice clears, and the
 * screen refetches once, when it is back.
 */
export function LiveUpdates({ topics }: { topics: readonly RealtimeTopic[] }) {
  const state = useLiveRefresh(topics);
  return (
    <output aria-live="polite" className="contents">
      {state === "disconnected" && (
        <p className="mb-4 rounded-md border border-waiting bg-waiting-soft px-4 py-2.5 font-semibold text-waiting">
          You&apos;re offline. This screen may be out of date; it updates when the connection is
          back.
        </p>
      )}
    </output>
  );
}
