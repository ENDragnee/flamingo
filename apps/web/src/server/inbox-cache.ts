import type { NotificationView } from "@waldo/contracts";
import type { Redis } from "@waldo/redis";
import { keySegment } from "./redis";

/**
 * How long a cached inbox may be served. Every write that changes one
 * clears it, so this is only a backstop: for a clear that failed while Redis
 * was down, or a read that filled the cache with the list as it was just
 * before a write committed.
 */
export const INBOX_CACHE_TTL_MS = 60_000;

/**
 * Each person's undismissed notifications, as `GET /api/v1/notifications`
 * answers them, cached in Redis (ARCH-006 §4) at
 * `{prefix}:{env}:cache:inbox:{userId}`. Notifying or dismissing clears the
 * recipient's (`Ctx.cache`, `{ kind: "inbox" }`) once the write has
 * committed. With Redis off the cache always misses, so every read goes to
 * Postgres, as it did before.
 */
export function createInboxCache(client: () => Redis) {
  const inboxKey = (userId: string) => client().keys.key("cache", "inbox", keySegment(userId));
  return {
    /** The inbox from the cache, else from `load`, which is then cached. */
    read(userId: string, load: () => Promise<NotificationView[]>): Promise<NotificationView[]> {
      return client().cache.getOrSet(inboxKey(userId), { ttlMs: INBOX_CACHE_TTL_MS }, load);
    },
    /** Clears these people's cached inboxes. Never throws: the TTL covers a failed clear. */
    async invalidate(userIds: readonly string[]): Promise<void> {
      if (userIds.length === 0) return;
      await client()
        .cache.del(...[...new Set(userIds)].map(inboxKey))
        .catch((error: unknown) => console.error("cache: inbox invalidation failed", error));
    },
  };
}
