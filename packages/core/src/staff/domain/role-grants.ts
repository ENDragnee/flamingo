import { PERMISSIONS, type StaffPermission } from "@waldo/capabilities";
import type { RoleGrantInput } from "@waldo/contracts";
import { err, ok, type Result } from "@waldo/shared";

/** A grant as a role stores it: `scope` is `null` for all scopes. */
export interface RoleGrant {
  permission: string;
  scope: string | null;
}

const declared = new Map<string, StaffPermission>(
  PERMISSIONS.map((permission) => [permission.key, permission]),
);

/**
 * Checks each grant against the permissions the code declares, and drops
 * duplicates and scoped grants already covered by an all-scopes one. Refused
 * with one message per grant the code does not declare.
 */
export function checkGrants(input: readonly RoleGrantInput[]): Result<RoleGrant[], string[]> {
  const messages: string[] = [];
  for (const { permission, scope } of input) {
    const definition = declared.get(permission);
    if (!definition) messages.push(`No such permission: ${permission}`);
    else if (scope !== undefined && !(definition.scopes ?? []).includes(scope)) {
      messages.push(`${permission} has no scope ${scope}`);
    }
  }
  if (messages.length > 0) return err(messages);

  const unscoped = new Set(input.filter((g) => g.scope === undefined).map((g) => g.permission));
  const seen = new Set<string>();
  const grants: RoleGrant[] = [];
  for (const { permission, scope } of input) {
    if (scope !== undefined && unscoped.has(permission)) continue;
    const id = `${permission} ${scope ?? ""}`;
    if (seen.has(id)) continue;
    seen.add(id);
    grants.push({ permission, scope: scope ?? null });
  }
  return ok(grants);
}

/** A stored grant the code no longer declares, or whose scope it no longer has. */
export function isStaleGrant(permission: string, scope: string | null): boolean {
  const definition = declared.get(permission);
  return !definition || (scope !== null && !(definition.scopes ?? []).includes(scope));
}

/**
 * The `n`th key to try for a role with this name (`Bar lead` → `bar_lead`,
 * then `bar_lead_2`, …); the first one no role has is its key.
 */
export function roleKeyCandidate(name: string, n: number): string {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "role";
  return n === 1 ? base : `${base}_${n}`;
}
