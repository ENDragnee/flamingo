import type { AuditEvent, AuditEventInput, AuditJson } from "./types";

/** Keys whose values are never stored, at any depth. */
export const DEFAULT_REDACTED_KEYS =
  /(?:password|secret|token|authorization|cookie|credential|api[-_]?key|private[-_]?key)/i;

export const REDACTED = "[REDACTED]";

export type Redactor = (value: AuditJson | null | undefined) => AuditJson | null;

/**
 * Replaces the value of every key that matches with `[REDACTED]`, at any
 * depth. `extraKeys` adds the app's own (an ID number, a passport); it is
 * matched case-insensitively against whole key names.
 */
export function createRedactor(extraKeys: readonly string[] = []): Redactor {
  const extra = new Set(extraKeys.map((key) => key.toLowerCase()));
  const sensitive = (key: string) =>
    DEFAULT_REDACTED_KEYS.test(key) || extra.has(key.toLowerCase());

  function redact(value: AuditJson): AuditJson {
    if (Array.isArray(value)) return value.map(redact);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, sensitive(key) ? REDACTED : redact(entry)]),
    );
  }

  return (value) => (value === undefined || value === null ? null : redact(value));
}

/** Fills every default once, so each sink receives a complete event, and redacts the values. */
export function normalizeAuditEvent<Action extends string, Entity extends string>(
  input: AuditEventInput<Action, Entity>,
  redact: Redactor,
  delivery: AuditEvent["delivery"],
): AuditEvent<Action, Entity> {
  const before = redact(input.before);
  const after = redact(input.after);
  return {
    action: input.action,
    target: {
      type: input.target.type,
      id: input.target.id ?? null,
      label: input.target.label ?? null,
    },
    actor: {
      id: input.actor?.id ?? null,
      label: input.actor?.label ?? null,
      type: input.actor?.type ?? (input.actor?.id ? "user" : "system"),
    },
    category: input.category ?? "mutation",
    outcome: input.outcome ?? "success",
    severity: input.severity ?? "info",
    reason: input.reason ?? null,
    before,
    after,
    changedFields: changedFieldNames(before, after),
    metadata: redact(input.metadata),
    request: {
      requestId: input.request?.requestId ?? null,
      sessionId: input.request?.sessionId ?? null,
      ipAddress: input.request?.ipAddress ?? null,
      userAgent: input.request?.userAgent ?? null,
      method: input.request?.method ?? null,
      path: input.request?.path ?? null,
    },
    delivery,
    occurredAt: input.occurredAt ?? new Date(),
  };
}

function changedFieldNames(before: AuditJson | null, after: AuditJson | null): string[] {
  if (!isObject(before) && !isObject(after)) return [];
  const left = isObject(before) ? before : {};
  const right = isObject(after) ? after : {};
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].filter((key) => JSON.stringify(left[key]) !== JSON.stringify(right[key]));
}

function isObject(value: AuditJson | null): value is { [key: string]: AuditJson } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
