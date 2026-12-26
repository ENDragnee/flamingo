import type { Db } from "./client";

/** An answer kept for an `Idempotency-Key`. */
export interface IdempotentAnswer {
  status: number;
  body: string;
  contentType: string | null;
}

/**
 * The `IdempotencyKey` table as the store `idempotent()` in `@waldo/api`
 * uses (DEC-0036). It matches that package's `IdempotencyStore`; this
 * package does not import the API, so the shape is repeated here.
 */
export interface IdempotencyRecords {
  claim(input: {
    callerId: string;
    key: string;
    fingerprint: string;
    now: Date;
    expiresAt: Date;
    staleBefore: Date;
  }): Promise<
    | { kind: "claimed" }
    | { kind: "replay"; answer: IdempotentAnswer }
    | { kind: "in_progress" }
    | { kind: "mismatch" }
  >;
  complete(input: {
    callerId: string;
    key: string;
    answer: IdempotentAnswer;
    now: Date;
  }): Promise<void>;
  release(input: { callerId: string; key: string }): Promise<void>;
  deleteExpired(now: Date): Promise<number>;
}

/**
 * Keeps idempotent answers in Postgres. A claim is one statement: it inserts
 * the row, or takes over one that expired or whose request died before
 * answering, so two retries arriving together never both run.
 */
export function createIdempotencyStore(db: Db): IdempotencyRecords {
  return {
    async claim({ callerId, key, fingerprint, now, expiresAt, staleBefore }) {
      // Twice at most: the row seen as taken may be released in between.
      for (let attempt = 0; attempt < 2; attempt++) {
        const claimed = await db.$queryRaw<unknown[]>`
          INSERT INTO "IdempotencyKey" ("callerId", "key", "fingerprint", "createdAt", "expiresAt")
          VALUES (${callerId}, ${key}, ${fingerprint}, ${now}, ${expiresAt})
          ON CONFLICT ("callerId", "key") DO UPDATE SET
            "fingerprint" = EXCLUDED."fingerprint",
            "status" = NULL,
            "body" = NULL,
            "contentType" = NULL,
            "createdAt" = EXCLUDED."createdAt",
            "completedAt" = NULL,
            "expiresAt" = EXCLUDED."expiresAt"
          WHERE "IdempotencyKey"."expiresAt" <= ${now}
             OR ("IdempotencyKey"."completedAt" IS NULL
                 AND "IdempotencyKey"."createdAt" < ${staleBefore})
          RETURNING 1`;
        if (claimed.length > 0) return { kind: "claimed" };

        const row = await db.idempotencyKey.findUnique({
          where: { callerId_key: { callerId, key } },
        });
        if (!row) continue;
        if (row.fingerprint !== fingerprint) return { kind: "mismatch" };
        if (row.status === null || row.completedAt === null) return { kind: "in_progress" };
        return {
          kind: "replay",
          answer: { status: row.status, body: row.body ?? "", contentType: row.contentType },
        };
      }
      return { kind: "in_progress" };
    },

    async complete({ callerId, key, answer, now }) {
      await db.idempotencyKey.updateMany({
        where: { callerId, key, completedAt: null },
        data: {
          status: answer.status,
          body: answer.body,
          contentType: answer.contentType,
          completedAt: now,
        },
      });
    },

    async release({ callerId, key }) {
      await db.idempotencyKey.deleteMany({ where: { callerId, key, completedAt: null } });
    },

    async deleteExpired(now) {
      const { count } = await db.idempotencyKey.deleteMany({ where: { expiresAt: { lte: now } } });
      return count;
    },
  };
}
