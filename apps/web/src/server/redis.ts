import { createDisabledRedis, createRedis, type Redis } from "@waldo/redis";
import { env } from "@/env";

const globalForRedis = globalThis as unknown as { flamingoRedis?: Redis };

/**
 * The app's one Redis client (ARCH-006 §4, DEC-0037), shared by every
 * feature, so the app opens one command connection and at most one
 * subscriber connection.
 *
 * With `REDIS_ENABLED=true` it is a real client; otherwise it is
 * `createDisabledRedis()`, whose cache always misses and whose rate limits
 * count in this process. Callers use it the same way either way and never
 * check the setting. Made on first use, so a build opens nothing, and kept
 * on `globalThis` so a dev reload does not open another connection.
 */
export function redis(): Redis {
  const config = { keyPrefix: env.REDIS_KEY_PREFIX, environment: env.NODE_ENV };
  return (globalForRedis.flamingoRedis ??=
    env.REDIS_ENABLED && env.REDIS_URL
      ? createRedis({ ...config, url: env.REDIS_URL })
      : createDisabledRedis(config));
}

/** Replaces each character a key segment may not hold (`[A-Za-z0-9_.:@+=-]`) with `_`. */
export function keySegment(value: string): string {
  return value.replace(/[^A-Za-z0-9_.:@+=-]/g, "_");
}
