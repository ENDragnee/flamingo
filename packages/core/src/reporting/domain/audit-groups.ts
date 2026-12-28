import {
  AUDIT_ACTION_GROUP_KEYS,
  AUDIT_ACTION_GROUPS,
  type AuditAction,
  type AuditActionGroup,
} from "@waldo/contracts";

/**
 * The audit log viewer's groups (EPIC-07/D13). `AUDIT_ACTION_GROUPS` puts
 * every action in exactly one; these look them up both ways.
 */

const GROUP_OF = new Map<string, AuditActionGroup>(
  AUDIT_ACTION_GROUP_KEYS.flatMap((group) =>
    AUDIT_ACTION_GROUPS[group].map((action) => [action, group] as const),
  ),
);

/** The group an action is in; `undefined` for a stored action outside the vocabulary. */
export function groupOfAction(action: string): AuditActionGroup | undefined {
  return GROUP_OF.get(action);
}

/** The actions of one group. */
export function actionsOfGroup(group: AuditActionGroup): readonly AuditAction[] {
  return AUDIT_ACTION_GROUPS[group];
}

/**
 * The actions a list filter keeps (D13: `group` and `actions` are ANDed):
 * `undefined` for no filter, else the actions in both; an empty answer
 * matches nothing.
 */
export function actionFilter(
  group: AuditActionGroup | undefined,
  actions: readonly AuditAction[] | undefined,
): AuditAction[] | undefined {
  const named = actions && actions.length > 0 ? actions : undefined;
  if (!group) return named ? [...named] : undefined;
  const inGroup = actionsOfGroup(group);
  return named ? named.filter((action) => inGroup.includes(action)) : [...inGroup];
}
