import { randomUUID } from "node:crypto";
import type { OrderableMenu } from "@waldo/contracts";
import type { OrderableMenuCache } from "@waldo/core/menu";
import { jsonCodec, rawCodec, type Redis } from "@waldo/redis";
import { redis } from "./redis";

/**
 * How long a kept menu may be served. Every menu write clears it, so this is
 * only a backstop: for a write made outside the use cases (the seed, a
 * script), or a clear that failed while Redis was down.
 */
export const MENU_CACHE_TTL_MS = 60_000;

/**
 * How long the generation lives. Longer than a kept menu by far, so an
 * entry kept while there was none has expired before it lapses again.
 */
const GENERATION_TTL_MS = 7 * 24 * 60 * 60_000;

/** Bump when the shape of `OrderableMenu` changes: an older entry is then a miss. */
const menuCodec = jsonCodec<OrderableMenu>({ version: 1 });

/**
 * The orderable menu (`GET /api/v1/menu`, EPIC-02/D5), kept in Redis
 * (ARCH-006 §4):
 *
 * - `{prefix}:{env}:cache:menu:gen`: the current generation, a random id.
 * - `{prefix}:{env}:cache:menu:orderable:{generation}`: the menu read under
 *   that generation.
 *
 * Clearing writes a new generation rather than deleting the menu. A read
 * that began before a write committed keeps what it loaded under the old
 * generation, where no later read looks, so it never serves the old menu
 * again. With Redis off, every read goes to Postgres, as before.
 *
 * Next's `use cache` with the `menu` tag (`MENU_CACHE_TAG` in `./cache`)
 * stays in front for the public page, expired after the generation is
 * bumped (EPIC-08/D18); this is the shared copy behind it, and the only one
 * for the API, which Next does not cache.
 */
export function createMenuCache(
  client: () => Redis,
  newGeneration: () => string = randomUUID,
): OrderableMenuCache & { clear(): Promise<void> } {
  const generationKey = () => client().keys.key("cache", "menu", "gen");
  const menuKey = (generation: string) =>
    client().keys.key("cache", "menu", "orderable", generation);

  return {
    async orderable(load) {
      const cache = client().cache;
      const generation = (await cache.get(generationKey(), rawCodec)) ?? "0";
      return cache.getOrSet(
        menuKey(generation),
        { ttlMs: MENU_CACHE_TTL_MS, codec: menuCodec },
        load,
      );
    },

    /** Starts a new generation, so the next read loads the menu again. Never throws. */
    async clear() {
      await client().cache.set(generationKey(), newGeneration(), {
        ttlMs: GENERATION_TTL_MS,
        codec: rawCodec,
      });
    },
  };
}

/** The app's menu cache, on its one Redis client. */
export const menuCache = createMenuCache(redis);
