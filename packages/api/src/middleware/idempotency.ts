import { z } from "@hono/zod-openapi";
import type { Clock } from "@waldo/shared";
import type { Context, MiddlewareHandler } from "hono";
import { ApiProblem } from "../errors";

/** The answer stored for a key and sent again for a repeat. */
export interface StoredAnswer {
  status: number;
  body: string;
  contentType: string | null;
}

/** What `claim` found for a caller's key. */
export type IdempotencyClaim =
  /** No live answer: this request holds the key now, so it runs. */
  | { kind: "claimed" }
  /** The first request finished: send its answer again. */
  | { kind: "replay"; answer: StoredAnswer }
  /** The first request is still running. */
  | { kind: "in_progress" }
  /** The key was used for a different method, path or body. */
  | { kind: "mismatch" };

/**
 * Where answers are kept (DEC-0036). `createIdempotencyStore(db)` in
 * `@waldo/db` keeps them in Postgres; `createMemoryIdempotencyStore()` keeps
 * them in memory, for tests.
 */
export interface IdempotencyStore {
  /**
   * Takes `(callerId, key)` for this request unless a live row holds it. A
   * row past `expiresAt`, or one still running that was claimed before
   * `staleBefore` (its request died), is taken over.
   */
  claim(input: {
    callerId: string;
    key: string;
    fingerprint: string;
    now: Date;
    expiresAt: Date;
    staleBefore: Date;
  }): Promise<IdempotencyClaim>;
  /** Stores the answer of the request that holds the key. */
  complete(input: {
    callerId: string;
    key: string;
    answer: StoredAnswer;
    now: Date;
  }): Promise<void>;
  /** Lets the key go without an answer (a 5xx or a throw), so a retry runs again. */
  release(input: { callerId: string; key: string }): Promise<void>;
  /** Deletes rows past their expiry, for the daily cleanup; returns how many. */
  deleteExpired(now: Date): Promise<number>;
}

export interface IdempotencyOptions {
  /**
   * Who is asking: keys of different callers never meet. Defaults to the
   * principal that `requirePermission` set; a public route passes its own
   * (`(c) => \`ip:${address}\``).
   */
  caller?: (c: Context) => string;
  /** How long an answer is replayed. 24 hours. */
  ttlMs?: number;
  /** After this long, a claim with no answer counts as abandoned. 60 seconds. */
  staleMs?: number;
}

export const IDEMPOTENCY_HEADER = "Idempotency-Key";
/** Set on a replayed answer. */
export const REPLAYED_HEADER = "Idempotent-Replayed";

const DAY_MS = 24 * 60 * 60 * 1000;
const KEY = /^[\x21-\x7e]{1,255}$/;
const KEY_MESSAGE = "Use 1 to 255 visible ASCII characters";

/**
 * The `Idempotency-Key` request header, for a route's `request.headers` so
 * the OpenAPI document and the generated client show it.
 */
export const idempotencyHeaders = z.object({
  "idempotency-key": z.string().regex(KEY, KEY_MESSAGE).optional().openapi({
    description:
      "Any unique string, such as a UUID, sent again unchanged with each retry of this request. A repeat within 24 hours gets the first answer back, with `Idempotent-Replayed: true`.",
  }),
});

/**
 * Lets a write be retried safely (EPIC-03/D9, DEC-0036). Put it in a route's
 * `middleware` after `requirePermission`:
 *
 *   middleware: [requirePermission(deps.guard, "service.round.send"), idempotent(deps)]
 *
 * A request without the header runs as usual. With it, the first request
 * from a caller runs and its answer is stored; a repeat with the same
 * method, path and body gets that answer again without running. The same
 * key with a different request is refused (`validation`), and a repeat
 * while the first still runs gets `conflict`. A 5xx answer is not stored.
 * Without a store in `deps`, the header is ignored.
 */
export function idempotent(
  deps: { idempotency?: IdempotencyStore | undefined; clock: Clock },
  options: IdempotencyOptions = {},
): MiddlewareHandler {
  const ttlMs = options.ttlMs ?? DAY_MS;
  const staleMs = options.staleMs ?? 60_000;
  const callerOf = options.caller ?? principalId;

  return async (c, next) => {
    const key = c.req.header(IDEMPOTENCY_HEADER);
    const store = deps.idempotency;
    if (key === undefined || !store) return next();
    if (!KEY.test(key)) {
      throw new ApiProblem("validation", "Some fields are not valid", {
        fields: [{ field: IDEMPOTENCY_HEADER, messages: [KEY_MESSAGE] }],
      });
    }

    const callerId = callerOf(c);
    const fingerprint = await fingerprintOf(c);
    const now = deps.clock.now();
    const claim = await store.claim({
      callerId,
      key,
      fingerprint,
      now,
      expiresAt: new Date(now.getTime() + ttlMs),
      staleBefore: new Date(now.getTime() - staleMs),
    });

    switch (claim.kind) {
      case "replay":
        return replay(claim.answer);
      case "in_progress":
        throw new ApiProblem(
          "conflict",
          "A request with this Idempotency-Key is still being handled. Try again in a moment",
        );
      case "mismatch":
        throw new ApiProblem("validation", "This Idempotency-Key was used for another request", {
          fields: [{ field: IDEMPOTENCY_HEADER, messages: ["Use a new key for a new request"] }],
        });
      case "claimed":
        break;
    }

    try {
      await next();
    } catch (error) {
      await store.release({ callerId, key });
      throw error;
    }
    // A refusal thrown in the handler (an ApiProblem) has already become
    // `c.res` here; it is stored like any answer below 500.
    if (c.res.status >= 500) {
      await store.release({ callerId, key });
      return;
    }
    const answer: StoredAnswer = {
      status: c.res.status,
      body: await c.res.clone().text(),
      contentType: c.res.headers.get("content-type"),
    };
    await store.complete({ callerId, key, answer, now: deps.clock.now() });
  };
}

function principalId(c: Context): string {
  const principal = c.get("principal") as { id?: unknown } | undefined;
  if (typeof principal?.id !== "string") {
    // A programming error: the route has no permission check before this.
    throw new Error("idempotent() needs requirePermission before it, or a caller option");
  }
  return principal.id;
}

/** SHA-256 of the method, path with query, and body. Hono keeps the body for the validators. */
async function fingerprintOf(c: Context): Promise<string> {
  const url = new URL(c.req.url);
  const body = c.req.method === "GET" || c.req.method === "HEAD" ? "" : await c.req.text();
  const bytes = new TextEncoder().encode(`${c.req.method}\n${url.pathname}${url.search}\n${body}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function replay(answer: StoredAnswer): Response {
  const headers = new Headers({ [REPLAYED_HEADER]: "true" });
  if (answer.contentType) headers.set("content-type", answer.contentType);
  const empty = answer.status === 204 || answer.status === 304;
  return new Response(empty ? null : answer.body, { status: answer.status, headers });
}

interface MemoryRow {
  fingerprint: string;
  answer: StoredAnswer | null;
  createdAt: Date;
  expiresAt: Date;
}

/** An in-process store with the Postgres store's behaviour, for tests and local work. */
export function createMemoryIdempotencyStore(): IdempotencyStore & { size(): number } {
  const rows = new Map<string, MemoryRow>();
  const id = (callerId: string, key: string) => JSON.stringify([callerId, key]);
  return {
    async claim({ callerId, key, fingerprint, now, expiresAt, staleBefore }) {
      const existing = rows.get(id(callerId, key));
      const free =
        !existing ||
        existing.expiresAt <= now ||
        (existing.answer === null && existing.createdAt < staleBefore);
      if (free) {
        rows.set(id(callerId, key), { fingerprint, answer: null, createdAt: now, expiresAt });
        return { kind: "claimed" };
      }
      if (existing.fingerprint !== fingerprint) return { kind: "mismatch" };
      return existing.answer
        ? { kind: "replay", answer: existing.answer }
        : { kind: "in_progress" };
    },
    async complete({ callerId, key, answer }) {
      const existing = rows.get(id(callerId, key));
      if (existing) existing.answer = answer;
    },
    async release({ callerId, key }) {
      // Like the table's: a completed answer is never dropped.
      if (rows.get(id(callerId, key))?.answer === null) rows.delete(id(callerId, key));
    },
    async deleteExpired(now) {
      let deleted = 0;
      for (const [rowId, row] of rows) {
        if (row.expiresAt <= now) {
          rows.delete(rowId);
          deleted += 1;
        }
      }
      return deleted;
    },
    size: () => rows.size,
  };
}
