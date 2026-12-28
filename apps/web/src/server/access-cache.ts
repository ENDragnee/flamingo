import type { FeatureFlagKey } from "@waldo/contracts";
import type { CacheInvalidation, CachedData } from "@waldo/core/settings";
import type { StoredRole } from "@waldo/db";
import type { Redis } from "@waldo/redis";
import { createMenuCache } from "./menu-cache";
import { keySegment } from "./redis";

/**
 * How long a cached role or set of flags may be served. Every write that
 * changes one clears it (`invalidate`), so this is only a backstop: for a
 * write made outside the use cases (a migration, a script), or a clear that
 * failed while Redis was down.
 */
export const ACCESS_CACHE_TTL_MS = 60_000;

/** Every cached set of flags, cleared when any flag changes. */
const FLAGS_TAG = "access:flags";
/** One account's cached flags, cleared when the account changes. */
const accountTag = (id: string) => `access:account:${keySegment(id)}`;

/**
 * The role with its grants and each person's flags, which the guard reads
 * on every request (ARCH-005 §3), cached in Redis (ARCH-006 §4):
 *
 * - `{prefix}:{env}:cache:access:role:{roleKey}`: the role with its grants.
 * - `{prefix}:{env}:cache:access:flags:{userId}:{roleKey}`: the flags on for
 *   that person while they hold that role, tagged `access:flags` and
 *   `access:account:{userId}`.
 *
 * The session is never cached: Better Auth reads it from Postgres on every
 * request, so a deactivated account is refused at once. With Redis off,
 * every read goes to Postgres, as it did before.
 */
export function createAccessCache(client: () => Redis) {
  const menu = createMenuCache(client);
  const roleKey = (key: string) => client().keys.key("cache", "access", "role", keySegment(key));
  const flagsKey = (userId: string, role: string) =>
    client().keys.key("cache", "access", "flags", keySegment(userId), keySegment(role));

  return {
    /** The role from the cache, else from `load`. A missing role is not cached. */
    async role(key: string, load: () => Promise<StoredRole | null>): Promise<StoredRole | null> {
      const cache = client().cache;
      const cached = await cache.get<StoredRole>(roleKey(key));
      if (cached) return cached;
      const role = await load();
      if (role) await cache.set(roleKey(key), role, { ttlMs: ACCESS_CACHE_TTL_MS });
      return role;
    },

    /** The flags on for this person with this role, from the cache, else from `load`. */
    async flags(
      userId: string,
      role: string,
      load: () => Promise<ReadonlySet<FeatureFlagKey>>,
    ): Promise<ReadonlySet<FeatureFlagKey>> {
      const keys = await client().cache.getOrSet<FeatureFlagKey[]>(
        flagsKey(userId, role),
        { ttlMs: ACCESS_CACHE_TTL_MS, tags: [FLAGS_TAG, accountTag(userId)] },
        async () => [...(await load())],
      );
      return new Set(keys);
    },

    /**
     * `Ctx.cache`: clears what a committed write changed. Awaited by the use
     * case before it answers, so the writer's next request, and everyone
     * else's, reads the change. Never throws: a clear that fails while Redis
     * is down is covered by the TTL.
     */
    invalidation: {
      async invalidate(...data: CachedData[]): Promise<void> {
        const cache = client().cache;
        await Promise.all(
          data.map((item) => {
            switch (item.kind) {
              case "role":
                return cache.del(roleKey(item.key));
              case "account":
                return cache.delByTag(accountTag(item.id));
              case "feature-flags":
                return cache.delByTag(FLAGS_TAG);
              case "menu":
                return menu.clear();
              case "site":
                // Only Next caches the site's facts: `appCache` expires its tag.
                return undefined;
            }
          }),
        ).catch((error: unknown) => console.error("cache: invalidation failed", error));
      },
    } satisfies CacheInvalidation,
  };
}
