import { createAuditService, type AuditService } from "@waldo/audit";
import { AUDIT_REDACTED_KEYS, type AuditAction, type AuditEntityType } from "@waldo/contracts";
import { createAuditStore, type Tx } from "@waldo/db";
import { db } from "./db";

export type FlamingoAudit = AuditService<Tx, AuditAction, AuditEntityType>;

const globalForAudit = globalThis as unknown as { flamingoAudit?: FlamingoAudit };

/**
 * Flamingo's audit log (ARCH-006 §7). Use cases call
 * `audit.inTransaction(tx, …)`; failed sign-ins and refused requests go
 * through `record` with `delivery: "buffered"`, and the `/api` route flushes
 * them after each response. One instance per process, kept across dev
 * reloads so only one flush timer runs.
 */
export const audit: FlamingoAudit = (globalForAudit.flamingoAudit ??= createAuditService<
  Tx,
  AuditAction,
  AuditEntityType
>({
  ...createAuditStore<AuditAction, AuditEntityType>(db),
  buffer: { batchSize: 50, flushIntervalMs: 2_000, maxBufferedEvents: 5_000 },
  redactKeys: AUDIT_REDACTED_KEYS,
  onDropped: (events, reason) =>
    console.error(`audit: dropped ${events.length} entries (${reason})`),
  onDeliveryError: (error) => console.error("audit: a write failed", error),
  onBestEffortError: (error) => console.error("audit: an entry was not written", error),
}));
