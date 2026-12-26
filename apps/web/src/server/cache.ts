import type { CacheInvalidation, CachedData } from "@waldo/core/settings";
import { accessCache } from "./auth";
import { createInboxCache } from "./inbox-cache";
import { redis } from "./redis";

/** Each person's cached inbox (`./inbox-cache`). */
export const inboxCache = createInboxCache(redis);

/**
 * `Ctx.cache`: clears every cached copy of what a committed write changed,
 * each kind in the cache that holds it. Never rejects.
 */
export const appCache: CacheInvalidation = {
  async invalidate(...data: CachedData[]): Promise<void> {
    const inboxes = data.flatMap((item) => (item.kind === "inbox" ? [item.userId] : []));
    const access = data.filter((item) => item.kind !== "inbox");
    await Promise.all([
      access.length > 0 ? accessCache.invalidation.invalidate(...access) : undefined,
      inboxCache.invalidate(inboxes),
    ]);
  },
};
