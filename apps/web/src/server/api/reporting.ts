import type { ReportingModuleDeps } from "@waldo/api";
import { auditLog } from "@/server/api/reporting/audit-log";
import { dashboard } from "@/server/api/reporting/dashboard";
import { exceptions } from "@/server/api/reporting/exceptions";
import { revenue } from "@/server/api/reporting/revenue";
import { tips } from "@/server/api/reporting/tips";

/**
 * The reporting module's use cases for `@waldo/api` (EPIC-07/D1,
 * EPIC-11/D5), one group per feature, each wired in its own file in
 * `reporting/`. A group that is still `undefined` answers `unavailable`.
 */
export const reporting: ReportingModuleDeps = { dashboard, revenue, tips, exceptions, auditLog };
