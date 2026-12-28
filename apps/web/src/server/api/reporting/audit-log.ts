import type { ReportingAuditLogDeps } from "@waldo/api";

/**
 * The audit log viewer and its export (FEATURE-0706), wired from `@waldo/core/reporting` by that feature.
 * Until then the routes answer `unavailable`.
 */
export const auditLog: ReportingAuditLogDeps | undefined = undefined;
