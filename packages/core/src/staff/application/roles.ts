import { ADMIN_ROLE, PERMISSIONS, type StaffPermission } from "@waldo/capabilities";
import type {
  AuditAction,
  CreateRole,
  FieldError,
  RoleGrantInput,
  RoleView,
  UpdateRole,
} from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import { conditionalUpdate, Prisma, withTx, type Tx } from "@waldo/db";
import { err, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { roleCheck, type RoleChange } from "../domain/role-rules";

const MANAGE = "staff.role.manage";

const NOT_FOUND: DomainError = { code: "not_found", message: "No such role" };
const NAME_TAKEN: DomainError = {
  code: "conflict",
  message: "This name is already taken",
  fields: [{ field: "name", messages: ["This name is already taken"] }],
};

const ROLE_SELECT = {
  key: true,
  name: true,
  system: true,
  version: true,
  permissions: {
    select: { permission: true, scope: true },
    orderBy: [{ permission: "asc" }, { scope: "asc" }],
  },
  _count: { select: { users: true } },
} as const satisfies Prisma.RoleSelect;
type RoleRow = Prisma.RoleGetPayload<{ select: typeof ROLE_SELECT }>;

/** Every role, system roles first, then by name, with how many accounts hold each. */
export async function listRoles(ctx: Ctx): Promise<RoleView[]> {
  ctx.access.assert(ctx.actor, MANAGE);
  const rows = await ctx.db.role.findMany({
    select: ROLE_SELECT,
    orderBy: [{ system: "desc" }, { name: "asc" }],
  });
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
      await tx.role.create({
        data: { key, name: input.name, system: false, permissions: { create: grants.value } },
      });
      const created = await tx.role.findUniqueOrThrow({ where: { key }, select: ROLE_SELECT });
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
      const before = await tx.role.findUnique({ where: { key }, select: ROLE_SELECT });
      if (!before) return err(NOT_FOUND);
      assertAllowed(ctx, before, "edit");
      if (!grants.ok) return grants;
      if (await nameTaken(tx, input.name, key)) return err(NAME_TAKEN);

      const updated = await conditionalUpdate(tx.role, {
        where: { key, version: input.version },
        data: { name: input.name, version: { increment: 1 } },
      });
      if (!updated.ok) return updated;
      await tx.rolePermission.deleteMany({ where: { roleKey: key } });
      await tx.rolePermission.createMany({
        data: grants.value.map((grant) => ({ ...grant, roleKey: key })),
      });

      const after = await tx.role.findUniqueOrThrow({ where: { key }, select: ROLE_SELECT });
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
    await tx.$queryRaw`SELECT 1 FROM "Role" WHERE "key" = ${key} FOR UPDATE`;
    const before = await tx.role.findUnique({ where: { key }, select: ROLE_SELECT });
    if (!before) return err(NOT_FOUND);
    assertAllowed(ctx, before, "delete");

    await tx.role.delete({ where: { key } });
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
  const holders = await tx.user.findMany({
    where: { role: result.value.key },
    select: { id: true },
  });
  for (const { id } of holders) ctx.events.add(userTopic(id), event);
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

const declared = new Map<string, StaffPermission>(
  PERMISSIONS.map((permission) => [permission.key, permission]),
);

/**
 * Checks each grant against the permissions the code declares, and drops
 * duplicates and scoped grants already covered by an all-scopes one.
 */
function checkGrants(
  input: readonly RoleGrantInput[],
): Result<{ permission: string; scope: string | null }[], DomainError> {
  const messages: string[] = [];
  for (const { permission, scope } of input) {
    const definition = declared.get(permission);
    if (!definition) messages.push(`No such permission: ${permission}`);
    else if (scope !== undefined && !(definition.scopes ?? []).includes(scope)) {
      messages.push(`${permission} has no scope ${scope}`);
    }
  }
  if (messages.length > 0) {
    const fields: FieldError[] = [{ field: "permissions", messages }];
    return err({ code: "validation", message: "Some fields are not valid", fields });
  }

  const unscoped = new Set(input.filter((g) => g.scope === undefined).map((g) => g.permission));
  const seen = new Set<string>();
  const grants: { permission: string; scope: string | null }[] = [];
  for (const { permission, scope } of input) {
    if (scope !== undefined && unscoped.has(permission)) continue;
    const id = `${permission} ${scope ?? ""}`;
    if (seen.has(id)) continue;
    seen.add(id);
    grants.push({ permission, scope: scope ?? null });
  }
  return ok(grants);
}

async function nameTaken(tx: Tx, name: string, exceptKey?: string): Promise<boolean> {
  // `name` is citext, so this compares without case.
  const found = await tx.role.findUnique({ where: { name }, select: { key: true } });
  return found !== null && found.key !== exceptKey;
}

/** A key made from the name (`Bar lead` → `bar_lead`), numbered if one is taken. */
async function freeKey(tx: Tx, name: string): Promise<string> {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "role";
  for (let n = 1; ; n++) {
    const key = n === 1 ? base : `${base}_${n}`;
    if ((await tx.role.count({ where: { key } })) === 0) return key;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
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
    permissions: row.permissions.map(({ permission, scope }) => {
      const definition = declared.get(permission);
      const stale = !definition || (scope !== null && !(definition.scopes ?? []).includes(scope));
      return { permission, scope, stale };
    }),
    version: row.version,
  };
}
