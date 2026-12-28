import type { Db } from "./client";
import type { Prisma } from "./generated/prisma/client";
import type { Tx } from "./tx";

/** One message of the realtime outbox: the signals of one committed write. */
export interface OutboxEntry<Signal> {
  id: string;
  signals: Signal[];
}

/**
 * The `OutboxMessage` table: live-update signals written in the transaction
 * of the write that caused them, so a process that dies before publishing
 * loses none. The app publishes each message once it commits and marks it
 * sent; a job republishes what was left unsent. What a signal holds is the
 * app's: this store keeps it as JSON.
 */
export interface OutboxStore<Signal> {
  /** Writes one message, through the write's own transaction when there is one. */
  write(tx: Db | Tx, entry: OutboxEntry<Signal> & { createdAt: Date }): Promise<void>;
  /** Marks messages sent. A message already sent or deleted is skipped. */
  markSent(ids: readonly string[], now: Date): Promise<void>;
  /**
   * Takes up to `limit` unsent messages, oldest first, written before
   * `before` and not tried since then, and records the attempt. Two callers
   * at once take different messages (`FOR UPDATE SKIP LOCKED`).
   */
  claimUnsent(input: { before: Date; now: Date; limit: number }): Promise<OutboxEntry<Signal>[]>;
  /** Deletes messages sent before `before`; returns how many. */
  deleteSent(before: Date): Promise<number>;
  /** Deletes messages still unsent that were written before `before`; returns how many. */
  deleteUnsent(before: Date): Promise<number>;
}

export function createOutboxStore<Signal>(db: Db): OutboxStore<Signal> {
  return {
    async write(tx, { id, signals, createdAt }) {
      await tx.outboxMessage.create({
        data: { id, signals: signals as unknown as Prisma.InputJsonValue, createdAt },
        select: { id: true },
      });
    },

    async markSent(ids, now) {
      if (ids.length === 0) return;
      await db.outboxMessage.updateMany({
        where: { id: { in: [...ids] }, sentAt: null },
        data: { sentAt: now },
      });
    },

    async claimUnsent({ before, now, limit }) {
      const rows = await db.$queryRaw<{ id: string; signals: unknown; createdAt: Date }[]>`
        UPDATE "OutboxMessage" AS m
        SET "attempts" = m."attempts" + 1, "lastAttemptAt" = ${now}
        WHERE m."id" IN (
          SELECT "id" FROM "OutboxMessage"
          WHERE "sentAt" IS NULL
            AND "createdAt" < ${before}
            AND ("lastAttemptAt" IS NULL OR "lastAttemptAt" < ${before})
          ORDER BY "createdAt", "id"
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        RETURNING m."id", m."signals", m."createdAt"`;
      // RETURNING keeps no order; publish oldest first.
      return rows
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
        .map(({ id, signals }) => ({ id, signals: signals as Signal[] }));
    },

    async deleteSent(before) {
      const { count } = await db.outboxMessage.deleteMany({ where: { sentAt: { lt: before } } });
      return count;
    },

    async deleteUnsent(before) {
      const { count } = await db.outboxMessage.deleteMany({
        where: { sentAt: null, createdAt: { lt: before } },
      });
      return count;
    },
  };
}
