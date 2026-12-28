import type { CacheInvalidation, CachedData } from "@waldo/core/settings";
import { revalidateTag } from "next/cache";
import { accessCache } from "./auth";
import { createInboxCache } from "./inbox-cache";
import { redis } from "./redis";

/** Each person's cached inbox (`./inbox-cache`). */
export const inboxCache = createInboxCache(redis);

/** The cache tag of the public menu's `use cache` reads (EPIC-02/D5, EPIC-08/D18). */
export const MENU_CACHE_TAG = "menu";
/** The cache tag of the public site's facts (EPIC-08/D18). */
export const SITE_CACHE_TAG = "site";

/**
 * Expires one of Next's cache tags at once (EPIC-08/D18): with
 * `{ expire: 0 }` the next visitor waits for the new page rather than being
 * served the old one while it is made, so a sold-out item shows on the next
 * load. It runs here, in the app, because packages may not import Next.
 */
function expireTag(tag: string): void {
  revalidateTag(tag, { expire: 0 });
}

/**
 * `Ctx.cache`: clears every cached copy of what a committed write changed,
 * each kind in the cache that holds it. Never rejects.
 *
 * The menu's and the site's Next tags are expired last, after the Redis
 * copies are cleared (the menu's generation bumped), so a page made in
 * between never re-caches the old Redis menu (EPIC-08/D18). Use cases call
 * this after their transaction has committed.
 */
export const appCache: CacheInvalidation = {
  async invalidate(...data: CachedData[]): Promise<void> {
    const inboxes = data.flatMap((item) => (item.kind === "inbox" ? [item.userId] : []));
    const access = data.filter((item) => item.kind !== "inbox" && item.kind !== "site");
    await Promise.all([
      access.length > 0 ? accessCache.invalidation.invalidate(...access) : undefined,
      inboxCache.invalidate(inboxes),
    ]);
    try {
      if (data.some((item) => item.kind === "menu")) expireTag(MENU_CACHE_TAG);
      if (data.some((item) => item.kind === "site")) expireTag(SITE_CACHE_TAG);
    } catch (error) {
      // Outside a Next request (a script) there is no cache to expire.
      console.error("cache: expiring a page tag failed", error);
    }
  },
};
