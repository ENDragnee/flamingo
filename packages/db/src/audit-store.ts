import type { AuditEvent, AuditSink, TransactionalAuditSink } from "@waldo/audit";
import type { Db } from "./client";
import { Prisma } from "./generated/prisma/client";
import type { Tx } from "./tx";

/** One `AuditEntry` row for an event. A null JSON value leaves the column NULL. */
export function toAuditEntryData(event: AuditEvent): Prisma.AuditEntryUncheckedCreateInput {
  return {
    at: event.occurredAt,
    actorId: event.actor.id,
    actorLabel: event.actor.label,
    action: event.action,
    entityType: event.target.type,
    entityId: event.target.id,
    before: json(event.before),
    after: json(event.after),
    reason: event.reason,
    requestId: event.request.requestId,
    ipAddress: event.request.ipAddress,
    userAgent: event.request.userAgent,
    category: event.category,
    outcome: event.outcome,
    severity: event.severity,
    metadata: json(event.metadata),
  };
}

function json(value: AuditEvent["before"]): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue);
}

/**
 * The `@waldo/audit` sinks over the `AuditEntry` table, which the database
 * keeps append-only (DEC-0018). The transactional sink writes through the
 * caller's `tx`; the other writes at once, and in batches for buffered events.
 */
export function createAuditStore<Action extends string, Entity extends string>(
  db: Db,
): {
  transactionalSink: TransactionalAuditSink<Tx, Action, Entity>;
  sink: AuditSink<Action, Entity>;
} {
  return {
    transactionalSink: {
      async record(tx, event) {
        await tx.auditEntry.create({ data: toAuditEntryData(event) });
      },
    },
    sink: {
      async record(event) {
        await db.auditEntry.create({ data: toAuditEntryData(event) });
      },
      async recordMany(events) {
        await db.auditEntry.createMany({ data: events.map(toAuditEntryData) });
      },
    },
  };
}
