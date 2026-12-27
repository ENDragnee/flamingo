import type { InnRoomChargeDeps } from "@waldo/api";
import { chargeToRoom, type RoomChargeLimiter } from "@waldo/core/billing";
import { chargeableRooms } from "@waldo/core/inn";
import type { Redis, RateLimitOptions } from "@waldo/redis";
import { contextFor } from "@/server/context";
import { keySegment, redis } from "@/server/redis";

const MINUTE = 60_000;

/**
 * Charge to room's wrong-surname limit (EPIC-06/D19): five wrong surnames
 * for one room within 15 minutes refuse charges to that room for 15
 * minutes, even with the right surname. `Ctx` has no limiter, so this file
 * builds it on the app's Redis client (`rateLimit.hit`, as
 * `@/server/rate-limit` does) and hands it in `RoomChargeCtx`.
 *
 * `rateLimit.hit` counts with every call, and a right surname must count
 * nothing, so the limit keeps two keys per room: `surname`, which counts the
 * wrong ones (the fifth goes over a limit of four), and `blocked`, which the
 * fifth sets for 15 minutes and every charge looks at first. Looking counts
 * on `blocked` against a limit nobody reaches, so only its block refuses.
 * With Redis off, or while it is down, both count in this process
 * (ARCH-006 §4).
 */
const WRONG_SURNAMES: RateLimitOptions = { windowMs: 15 * MINUTE, limit: 4, blockMs: 15 * MINUTE };
const BLOCK: RateLimitOptions = { windowMs: 15 * MINUTE, limit: 0, blockMs: 15 * MINUTE };
const LOOK: RateLimitOptions = { windowMs: 15 * MINUTE, limit: Number.MAX_SAFE_INTEGER };

/** The limiter on `client`; exported for its tests. */
export function roomChargeLimiter(client: () => Redis = redis): RoomChargeLimiter {
  const keyOf = (roomId: string, kind: "surname" | "blocked") =>
    client().keys.key("ratelimit", "room-charge", kind, keySegment(roomId));
  return {
    async check(roomId) {
      const verdict = await client().rateLimit.hit(keyOf(roomId, "blocked"), LOOK);
      return { allowed: verdict.allowed, retryAfterMs: verdict.allowed ? 0 : verdict.resetAfterMs };
    },
    async wrongSurname(roomId) {
      const verdict = await client().rateLimit.hit(keyOf(roomId, "surname"), WRONG_SURNAMES);
      if (verdict.allowed) return { allowed: true, retryAfterMs: 0 };
      const block = await client().rateLimit.hit(keyOf(roomId, "blocked"), BLOCK);
      return { allowed: false, retryAfterMs: block.resetAfterMs };
    },
  };
}

const limiter = roomChargeLimiter();

/** Charge to room and the chargeable rooms (FEATURE-0606), wired from `@waldo/core`. */
export const roomCharge: InnRoomChargeDeps = {
  chargeableRooms: (actor) => chargeableRooms(contextFor(actor)),
  chargeToRoom: (actor, partId, input, headers) =>
    chargeToRoom({ ...contextFor(actor, headers), limiter }, partId, input),
};
