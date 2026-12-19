import type { AuditEventInput, AuditJson } from "./types";

export const AUDIT_MUTATION_OPERATIONS = ["created", "updated", "deleted"] as const;
export type AuditMutationOperation = (typeof AUDIT_MUTATION_OPERATIONS)[number];

/**
 * The entry for one create, update or delete. The action defaults to
 * `<entity>.<operation>` (`staff.updated`); pass `action` when the app's
 * vocabulary names it differently (`staff.deactivated`).
 */
export function captureMutation<Action extends string, Entity extends string>(input: {
  target: AuditEventInput<Action, Entity>["target"];
  operation: AuditMutationOperation;
  action?: Action;
  before?: AuditJson | null;
  after?: AuditJson | null;
  actor?: AuditEventInput["actor"];
  request?: AuditEventInput["request"];
  reason?: string | null;
  metadata?: AuditJson | null;
}): AuditEventInput<Action, Entity> {
  return {
    action: input.action ?? (`${input.target.type}.${input.operation}` as Action),
    target: input.target,
    category: "mutation",
    actor: input.actor,
    request: input.request,
    reason: input.reason,
    before: input.operation === "created" ? null : input.before,
    after: input.operation === "deleted" ? null : input.after,
    metadata: input.metadata,
  };
}
