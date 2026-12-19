/**
 * The closed sets every audit reader and writer agrees on. This file imports
 * nothing, so a schema or a UI can name them through `@waldo/audit/vocabulary`
 * without pulling in the writer.
 *
 * What an app audits (its actions and entity types) is not here: the app
 * declares its own vocabulary and passes it as type parameters (DEC-0023).
 */

/** Who acted: a signed-in user, or the system (a job, a webhook). */
export const AUDIT_ACTOR_TYPES = ["user", "system"] as const;
export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

/** Did the attempt succeed, get refused, or break? */
export const AUDIT_OUTCOMES = ["success", "denied", "failure"] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export const AUDIT_SEVERITIES = ["info", "warning", "error", "critical"] as const;
export type AuditSeverity = (typeof AUDIT_SEVERITIES)[number];

/** Why the entry exists, the first thing a reader filters on: changes versus refusals. */
export const AUDIT_CATEGORIES = ["mutation", "security", "system"] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

/**
 * How the entry reaches storage.
 *
 * - `transactional` is written in the caller's transaction and commits or
 *   rolls back with the business write.
 * - `immediate` is written at once, for events with no transaction to join.
 * - `buffered` is batched off the request path, for high-volume events whose
 *   cost the request should not pay (failed sign-ins, refused requests).
 */
export const AUDIT_DELIVERIES = ["transactional", "immediate", "buffered"] as const;
export type AuditDelivery = (typeof AUDIT_DELIVERIES)[number];
