import type { ReportingAuditLogDeps } from "@waldo/api";
import {
  auditActors,
  auditEntry,
  exportAuditEntries,
  listAuditEntries,
} from "@waldo/core/reporting";
import { contextFor } from "@/server/context";

/** The audit log viewer and its export (FEATURE-0706, EPIC-07/D13, D14). */
export const auditLog: ReportingAuditLogDeps = {
  list: (actor, query, headers) => listAuditEntries(contextFor(actor, headers), query),
  entry: (actor, id, headers) => auditEntry(contextFor(actor, headers), id),
  actors: (actor, headers) => auditActors(contextFor(actor, headers)),
  exportCsv: (actor, query, headers) => exportAuditEntries(contextFor(actor, headers), query),
};
