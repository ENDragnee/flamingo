import { ADMIN_ROLE } from "@waldo/capabilities";
import type {
  AuditAction,
  CreateStaff,
  ResetStaffPassword,
  StaffMember,
  UpdateStaff,
} from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, isUuid, newId, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { withTx } from "../../transaction";
import { staffCheck, type StaffChange } from "../domain/access-rules";
import { WAITER_ROLE } from "../domain/waiters";
import { isUniqueViolation } from "../repositories/errors";
import { roleExists } from "../repositories/roles";
import {
  activeAdminCount,
  banStaff,
  deleteSessions,
  emailTaken,
  findStaff,
  getStaff,
  insertStaff,
  lockAdmins,
  requirePasswordChange,
  setPassword,
  staffRows,
  unbanStaff,
  updateStaffDetails,
  type StaffRow,
} from "../repositories/staff-accounts";
import { waiterRoleLost, type StaffListeners } from "./waiters";

const MANAGE = "staff.account.manage";

/**
 * Hashes a password the way sign-in checks it. The app passes
 * `hashPassword` from `@waldo/auth/server`, so this package does not depend
 * on the sign-in library.
 */
export type HashPassword = (password: string) => Promise<string>;

const EMAIL_TAKEN: DomainError = {
  code: "conflict",
  message: "This email is already taken",
  fields: [{ field: "email", messages: ["This email is already taken"] }],
};
const NO_SUCH_ROLE: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "role", messages: ["No such role"] }],
};
const NOT_FOUND: DomainError = { code: "not_found", message: "No such staff member" };

/** Every staff account, active and deactivated, by name. */
export async function listStaff(ctx: Ctx): Promise<StaffMember[]> {
  ctx.access.assert(ctx.actor, MANAGE);
  const rows = await staffRows(ctx.db);
  return rows.map(toView);
}

/**
 * Adds a staff account with one role and a temporary password, which it must
 * change at first sign-in. Refuses an email another account has (in any
 * case) and a role that does not exist.
 */
export async function addStaff(
  ctx: Ctx,
  hashPassword: HashPassword,
  input: CreateStaff,
): Promise<Result<StaffMember, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  // Better Auth looks accounts up by lowercased email.
  const email = input.email.toLowerCase();
  const hash = await hashPassword(input.temporaryPassword);

  let result: Result<StaffMember, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<StaffMember, DomainError>> => {
      if (!(await roleExists(tx, input.role))) return err(NO_SUCH_ROLE);
      if (await emailTaken(tx, email)) return err(EMAIL_TAKEN);
      const id = newId();
      await insertStaff(tx, { id, name: input.name, email, role: input.role, passwordHash: hash });
      const created = await getStaff(tx, id);
      await record(ctx, tx, "staff.created", null, created);
      return staffChanged(ctx, ok(toView(created)));
    });
  } catch (error) {
    // Two admins adding the same email at once: the unique index decides.
    if (isUniqueViolation(error)) return err(EMAIL_TAKEN);
    throw error;
  }
  return committed(ctx, result);
}

/**
 * Changes a staff member's name and role. Refused with `record_changed` when
 * the account changed since the editor loaded `version` (DEC-0020), and by
 * rule when it would leave no active admin. A new role applies from that
 * person's next request, since every request loads the role. A waiter given
 * another role runs the `waiterRoleLost` listeners in this transaction.
 */
export async function updateStaff(
  ctx: Ctx,
  listeners: StaffListeners,
  id: string,
  input: UpdateStaff,
): Promise<Result<StaffMember, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(id)) return err(NOT_FOUND);

  const afterCommit: (() => void)[] = [];
  const result = await withTx(ctx.db, async (tx): Promise<Result<StaffMember, DomainError>> => {
    await lockAdmins(tx);
    const before = await findStaff(tx, id);
    if (!before) return err(NOT_FOUND);
    const roleChanged = input.role !== before.role;
    if (roleChanged && !(await roleExists(tx, input.role))) return err(NO_SUCH_ROLE);
    await assertAllowed(ctx, tx, before, roleChanged ? "role" : "details");

    const updated = await updateStaffDetails(tx, id, input.version, {
      name: input.name,
      role: input.role,
    });
    if (!updated.ok) return updated;
    if (before.role === WAITER_ROLE && input.role !== WAITER_ROLE && !before.banned) {
      afterCommit.push(...(await waiterRoleLost(listeners, ctx, tx, before)));
    }

    const after = await getStaff(tx, id);
    await record(ctx, tx, roleChanged ? "staff.role-changed" : "staff.updated", before, after);
    return staffChanged(ctx, ok(toView(after)));
  });
  return committed(ctx, result, afterCommit);
}

/**
 * Deactivates an account: bans it and deletes its sessions in one
 * transaction, so its next request is refused as signed out and its next
 * sign-in fails as a wrong password would. Refused by rule on one's own
 * account and on the last active admin; `record_changed` when it is already
 * deactivated. A waiter runs the `waiterRoleLost` listeners in this
 * transaction.
 */
export async function deactivateStaff(
  ctx: Ctx,
  listeners: StaffListeners,
  id: string,
): Promise<Result<StaffMember, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(id)) return err(NOT_FOUND);

  const afterCommit: (() => void)[] = [];
  const result = await withTx(ctx.db, async (tx): Promise<Result<StaffMember, DomainError>> => {
    await lockAdmins(tx);
    const before = await findStaff(tx, id);
    if (!before) return err(NOT_FOUND);
    await assertAllowed(ctx, tx, before, "deactivate");

    const updated = await banStaff(tx, id);
    if (!updated.ok) return updated;
    await deleteSessions(tx, id);
    if (before.role === WAITER_ROLE) {
      afterCommit.push(...(await waiterRoleLost(listeners, ctx, tx, before)));
    }

    const after = await getStaff(tx, id);
    await record(ctx, tx, "staff.deactivated", before, after);
    return staffChanged(ctx, ok(toView(after)));
  });
  return committed(ctx, result, afterCommit);
}

/** Lets a deactivated account sign in again. `record_changed` when it is already active. */
export async function reactivateStaff(
  ctx: Ctx,
  id: string,
): Promise<Result<StaffMember, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(id)) return err(NOT_FOUND);

  const result = await withTx(ctx.db, async (tx): Promise<Result<StaffMember, DomainError>> => {
    const before = await findStaff(tx, id);
    if (!before) return err(NOT_FOUND);
    await assertAllowed(ctx, tx, before, "reactivate");

    const updated = await unbanStaff(tx, id);
    if (!updated.ok) return updated;

    const after = await getStaff(tx, id);
    await record(ctx, tx, "staff.reactivated", before, after);
    return staffChanged(ctx, ok(toView(after)));
  });
  return committed(ctx, result);
}

/**
 * Sets a temporary password chosen by admin and requires a change at next
 * sign-in. The account's sessions end, so whoever held them signs in with
 * the new password. Refused by rule on one's own account: that goes through
 * changing one's own password.
 */
export async function resetStaffPassword(
  ctx: Ctx,
  hashPassword: HashPassword,
  id: string,
  input: ResetStaffPassword,
): Promise<Result<StaffMember, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(id)) return err(NOT_FOUND);
  const hash = await hashPassword(input.temporaryPassword);

  const result = await withTx(ctx.db, async (tx): Promise<Result<StaffMember, DomainError>> => {
    const before = await findStaff(tx, id);
    if (!before) return err(NOT_FOUND);
    await assertAllowed(ctx, tx, before, "password-reset");

    await requirePasswordChange(tx, id);
    await setPassword(tx, id, hash);
    await deleteSessions(tx, id);

    const after = await getStaff(tx, id);
    await record(ctx, tx, "staff.password-reset", before, after);
    return staffChanged(ctx, ok(toView(after)));
  });
  return committed(ctx, result);
}

/**
 * Tells open staff lists that the account changed, and the account's own
 * open screens on its `user:{id}` topic: a new role or a deactivation
 * applies there at once. Called inside the write's transaction, as its last
 * step, so the signals are sent once it commits and never if it rolls back.
 */
function staffChanged(
  ctx: Ctx,
  result: Result<StaffMember, DomainError>,
): Result<StaffMember, DomainError> {
  if (!result.ok) return result;
  const event = { type: "staff.changed", id: result.value.id } as const;
  ctx.events.add("staff", event);
  ctx.events.add(userTopic(result.value.id), event);
  return result;
}

/**
 * Once the write's transaction has committed (`withTx` has returned): clears
 * what is cached for the account (`ctx.cache`), so its next request reads
 * the change, then runs the listeners' `afterCommit` steps. A refusal
 * changed nothing, and runs neither.
 */
async function committed(
  ctx: Ctx,
  result: Result<StaffMember, DomainError>,
  afterCommit: readonly (() => void)[] = [],
): Promise<Result<StaffMember, DomainError>> {
  if (!result.ok) return result;
  await ctx.cache.invalidate({ kind: "account", id: result.value.id });
  for (const step of afterCommit) step();
  return result;
}

/** Runs the staff rules (`STAFF_ACCESS_RULES`) for this change to this account. */
async function assertAllowed(
  ctx: Ctx,
  tx: Tx,
  account: StaffRow,
  change: StaffChange,
): Promise<void> {
  const activeAdmin = account.role === ADMIN_ROLE && !account.banned;
  const lastActiveAdmin = activeAdmin && (await activeAdminCount(tx)) === 1;
  ctx.access.assert(ctx.actor, MANAGE, staffCheck({ id: account.id, lastActiveAdmin }, change));
}

/** The audit entry for one change, in the change's transaction (DEC-0018). */
function record(
  ctx: Ctx,
  tx: Tx,
  action: AuditAction,
  before: StaffRow | null,
  after: StaffRow,
): Promise<void> {
  return ctx.audit.inTransaction(tx, {
    action,
    target: { type: "staff", id: after.id, label: after.name },
    actor: { id: ctx.actor.id, label: ctx.actor.name },
    before: before && snapshot(before),
    after: snapshot(after),
    request: ctx.request,
  });
}

/**
 * What the audit log keeps of an account: never a password. The forced
 * change is renamed because the log redacts every key that names a password.
 */
function snapshot(row: StaffRow) {
  const { version: _version, mustChangePassword, ...view } = toView(row);
  return { ...view, role: view.role.key, mustChangeAtSignIn: mustChangePassword };
}

function toView(row: StaffRow): StaffMember {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: { key: row.role, name: row.roleRecord.name },
    status: row.banned ? "deactivated" : "active",
    mustChangePassword: row.mustChangePassword,
    version: row.version,
  };
}
