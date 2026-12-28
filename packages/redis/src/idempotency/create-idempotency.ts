import { createHash } from "node:crypto";
import type { Guard } from "../client/guard";
import type { Key, KeyBuilder } from "../keys/keys";
import { CLAIM_SCRIPT, COMPLETE_SCRIPT, RELEASE_SCRIPT } from "./scripts";
import type { IdempotencyClaim, IdempotencyKeys, IdempotentAnswer } from "./types";

export interface IdempotencyKeysDeps {
  guard: Guard;
  keys: KeyBuilder;
}

/** The stored claim; see `scripts.ts`. */
interface StoredClaim {
  f: string;
  c: number;
  e: number;
  a?: { s: number; b: string; t: string | null };
}

/**
 * Idempotency keys in Redis, under `idempotency:{sha256(callerId, key)}`.
 * Hashed because a key is any visible ASCII, which a key segment may not
 * hold, and because a caller id is not something to leave readable in a
 * keyspace. Each claim expires at `expiresAt` by itself.
 *
 * Fails to `unavailable`, never to `claimed`: a request that ran twice is
 * the one thing this exists to prevent, so the caller must decide.
 */
export function createIdempotencyKeys(deps: IdempotencyKeysDeps): IdempotencyKeys {
  const { guard, keys } = deps;
  const keyOf = (callerId: string, key: string): Key =>
    keys.key(
      "idempotency",
      createHash("sha256")
        .update(JSON.stringify([callerId, key]))
        .digest("hex"),
    );

  return {
    async claim({ callerId, key, fingerprint, now, expiresAt, staleBefore }) {
      const target = keyOf(callerId, key);
      const stored: StoredClaim = { f: fingerprint, c: now.getTime(), e: expiresAt.getTime() };
      const value = JSON.stringify(stored);
      const ttlMs = Math.max(1, expiresAt.getTime() - now.getTime());

      return guard.execute<IdempotencyClaim>({
        operation: "acquire",
        namespace: "idempotency",
        run: async (client) => {
          if (await client.setWithTtl(target, value, ttlMs, true)) return { kind: "claimed" };
          const [kind, held] = (await client.eval(
            CLAIM_SCRIPT,
            [target],
            [value, now.getTime(), staleBefore.getTime(), fingerprint, ttlMs],
          )) as [string, string | undefined];
          if (kind === "claimed" || kind === "mismatch" || kind === "in_progress") return { kind };
          return { kind: "replay", answer: answerOf(held) };
        },
        fallback: () => ({ kind: "unavailable" }),
        outcome: () => "ok",
      });
    },

    async complete({ callerId, key, answer }) {
      const stored: StoredClaim["a"] = { s: answer.status, b: answer.body, t: answer.contentType };
      return guard.execute<boolean>({
        operation: "set",
        namespace: "idempotency",
        run: async (client) =>
          (await client.eval(COMPLETE_SCRIPT, [keyOf(callerId, key)], [JSON.stringify(stored)])) ===
          1,
        fallback: () => false,
      });
    },

    async release({ callerId, key }) {
      return guard.execute<boolean>({
        operation: "release",
        namespace: "idempotency",
        run: async (client) =>
          (await client.eval(RELEASE_SCRIPT, [keyOf(callerId, key)], [])) === 1,
        fallback: () => false,
      });
    },
  };
}

function answerOf(held: string | undefined): IdempotentAnswer {
  const { a } = JSON.parse(held ?? "{}") as StoredClaim;
  if (!a) throw new Error("idempotency: a replayed claim has no answer");
  return { status: a.s, body: a.b, contentType: a.t ?? null };
}
