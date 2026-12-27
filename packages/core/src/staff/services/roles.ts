import { ADMIN_ROLE } from "@waldo/capabilities";
import type {
  AuditAction,
  CreateRole,
  FieldError,
  RoleGrantInput,
  RoleView,
  UpdateRole,
} from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { withTx } from "../../transaction";
import {
  checkGrants as grantsOf,
  isStaleGrant,
  roleKeyCandidate,
  type RoleGrant,
} from "../domain/role-grants";
import { roleCheck, type RoleChange } from "../domain/role-rules";
import { isUniqueViolation } from "../repositories/errors";
import {
  deleteRoleRow,
  findRole,
  getRole,
  insertRole,
  lockRole,
  renameRole,
  replaceGrants,
  roleHolders,
  roleKeyByName,
  roleKeyTaken,
  roleRows,
  type RoleRow,
} from "../repositories/roles";

const MANAGE = "staff.role.manage";

const NOT_FOUND: DomainError = { code: "not_found", message: "No such role" };
const NAME_TAKEN: DomainError = {
  code: "conflict",
  message: "This name is already taken",
  fields: [{ field: "name", messages: ["This name is already taken"] }],
};

/** Every role, system roles first, then by name, with how many accounts hold each. */
export async function listRoles(ctx: Ctx): Promise<RoleView[]> {
  ctx.access.assert(ctx.actor, MANAGE);
  const rows = await roleRows(ctx.db);
  return rows.map(toView);
}

/**
 * Creates a custom role with these permissions. Its key comes from the name
 * and never changes. Refuses a name another role has (in any case) and a
 * permission or scope the code does not declare.
 */
export async function createRole(
  ctx: Ctx,
  input: CreateRole,
): Promise<Result<RoleView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  const grants = checkGrants(input.permissions);
  if (!grants.ok) return grants;

  let result: Result<RoleView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<RoleView, DomainError>> => {
      if (await nameTaken(tx, input.name)) return err(NAME_TAKEN);
      const key = await freeKey(tx, input.name);
      await insertRole(tx, { key, name: input.name, grants: grants.value });
      const created = await getRole(tx, key);
      await record(ctx, tx, "role.created", null, created);
      return roleChanged(ctx, tx, ok(toView(created)));
    });
  } catch (error) {
    // Two admins creating the same name at once: the unique index decides.
    if (isUniqueViolation(error)) return err(NAME_TAKEN);
    throw error;
  }
  return await committed(ctx, result);
}

/**
 * Renames a role and replaces its permissions. Refused for admin by rule,
 * and with `record_changed` when the role changed since the editor loaded
 * `version` (DEC-0020). Stale permissions not sent back are removed. The
 * change applies from each holder's next request, since every request loads
 * the role.
 */
export async function updateRole(
  ctx: Ctx,
  key: string,
  input: UpdateRole,
): Promise<Result<RoleView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  const grants = checkGrants(input.permissions);

  let result: Result<RoleView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<RoleView, DomainError>> => {
      const before = await findRole(tx, key);
      if (!before) return err(NOT_FOUND);
      assertAllowed(ctx, before, "edit");
      if (!grants.ok) return grants;
      if (await nameTaken(tx, input.name, key)) return err(NAME_TAKEN);

      const updated = await renameRole(tx, key, input.version, input.name);
      if (!updated.ok) return updated;
      await replaceGrants(tx, key, grants.value);

      const after = await getRole(tx, key);
      await record(ctx, tx, "role.updated", before, after);
      return roleChanged(ctx, tx, ok(toView(after)));
    });
  } catch (error) {
    if (isUniqueViolation(error)) return err(NAME_TAKEN);
    throw error;
  }
  return await committed(ctx, result);
}

/**
 * Deletes a custom role. Refused by rule for every system role and while any
 * account, active or deactivated, holds it.
 */
export async function deleteRole(ctx: Ctx, key: string): Promise<Result<RoleView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);

  const result = await withTx(ctx.db, async (tx): Promise<Result<RoleView, DomainError>> => {
    // Holds the row until commit, so no account is moved onto it meanwhile
    // (the foreign key would refuse the delete anyway).
    await lockRole(tx, key);
    const before = await findRole(tx, key);
    if (!before) return err(NOT_FOUND);
    assertAllowed(ctx, before, "delete");

    await deleteRoleRow(tx, key);
    await record(ctx, tx, "role.deleted", before, null);
    return roleChanged(ctx, tx, ok(toView(before)));
  });
  return await committed(ctx, result);
}

/** Runs the role rules (`ROLE_ACCESS_RULES`) for this change to this role. */
function assertAllowed(ctx: Ctx, role: RoleRow, change: RoleChange): void {
  ctx.access.assert(
    ctx.actor,
    MANAGE,
    roleCheck({ key: role.key, system: role.system, staffCount: role._count.users }, change),
  );
}

/**
 * Tells open screens that the role changed: open staff lists on `staff`,
 * and each account holding the role on its own `user:{id}` topic, since its
 * permissions, screens and topics may differ now. Called inside the write's
 * transaction, as its last step, so the signals are sent once it commits.
 */
async function roleChanged(
  ctx: Ctx,
  tx: Tx,
  result: Result<RoleView, DomainError>,
): Promise<Result<RoleView, DomainError>> {
  if (!result.ok) return result;
  const event = { type: "role.changed", id: result.value.key } as const;
  ctx.events.add("staff", event);
  for (const id of await roleHolders(tx, result.value.key)) ctx.events.add(userTopic(id), event);
  return result;
}

/**
 * Clears the cached role once its transaction has committed, so every
 * holder's next request reads its new grants.
 */
async function committed(
  ctx: Ctx,
  result: Result<RoleView, DomainError>,
): Promise<Result<RoleView, DomainError>> {
  if (!result.ok) return result;
  await ctx.cache.invalidate({ kind: "role", key: result.value.key });
  return result;
}

/**
 * Checks each grant against the permissions the code declares, and drops
 * duplicates and scoped grants already covered by an all-scopes one.
 */
function checkGrants(input: readonly RoleGrantInput[]): Result<RoleGrant[], DomainError> {
  const grants = grantsOf(input);
  if (!grants.ok) {
    const fields: FieldError[] = [{ field: "permissions", messages: grants.error }];
    return err({ code: "validation", message: "Some fields are not valid", fields });
  }
  return grants;
}

async function nameTaken(tx: Tx, name: string, exceptKey?: string): Promise<boolean> {
  // `name` is citext, so this compares without case.
  const found = await roleKeyByName(tx, name);
  return found !== null && found !== exceptKey;
}

/** A key made from the name (`Bar lead` → `bar_lead`), numbered if one is taken. */
async function freeKey(tx: Tx, name: string): Promise<string> {
  for (let n = 1; ; n++) {
    const key = roleKeyCandidate(name, n);
    if (!(await roleKeyTaken(tx, key))) return key;
  }
}

/** The audit entry for one change, in the change's transaction (DEC-0018). */
function record(
  ctx: Ctx,
  tx: Tx,
  action: AuditAction,
  before: RoleRow | null,
  after: RoleRow | null,
): Promise<void> {
  const role = (after ?? before)!;
  return ctx.audit.inTransaction(tx, {
    action,
    target: { type: "role", id: role.key, label: role.name },
    actor: { id: ctx.actor.id, label: ctx.actor.name },
    before: before && snapshot(before),
    after: after && snapshot(after),
    request: ctx.request,
  });
}

function snapshot(row: RoleRow) {
  return {
    name: row.name,
    system: row.system,
    permissions: row.permissions.map(({ permission, scope }) =>
      scope === null ? permission : `${permission}:${scope}`,
    ),
  };
}

function toView(row: RoleRow): RoleView {
  return {
    key: row.key,
    name: row.name,
    system: row.system,
    grantsAll: row.key === ADMIN_ROLE,
    staffCount: row._count.users,
    permissions: row.permissions.map(({ permission, scope }) => ({
      permission,
      scope,
      stale: isStaleGrant(permission, scope),
    })),
    version: row.version,
  };
}
