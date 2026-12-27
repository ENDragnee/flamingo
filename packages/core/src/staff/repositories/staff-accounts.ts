import { ADMIN_ROLE } from "@waldo/capabilities";
import {
  conditionalUpdate,
  versionedUpdate,
  type Db,
  type Prisma,
  type RecordChanged,
  type Tx,
} from "@waldo/db";
import { newId, type Result } from "@waldo/shared";

/** What is read for the staff list. No password or hash: those live in `Account`. */
export const STAFF_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  banned: true,
  mustChangePassword: true,
  version: true,
  roleRecord: { select: { name: true } },
} as const satisfies Prisma.UserSelect;
export type StaffRow = Prisma.UserGetPayload<{ select: typeof STAFF_SELECT }>;

/** Every staff account, active and deactivated, by name. */
export function staffRows(db: Db | Tx): Promise<StaffRow[]> {
  return db.user.findMany({
    select: STAFF_SELECT,
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
}

export function findStaff(db: Db | Tx, id: string): Promise<StaffRow | null> {
  return db.user.findUnique({ where: { id }, select: STAFF_SELECT });
}

export function getStaff(db: Db | Tx, id: string): Promise<StaffRow> {
  return db.user.findUniqueOrThrow({ where: { id }, select: STAFF_SELECT });
}

/** Whether an account has this (lowercased) email. */
export async function emailTaken(tx: Tx, email: string): Promise<boolean> {
  return (await tx.user.findUnique({ where: { email }, select: { id: true } })) !== null;
}

/** Creates the account, then its credential with this password hash. */
export async function insertStaff(
  tx: Tx,
  account: { id: string; name: string; email: string; role: string; passwordHash: string },
): Promise<void> {
  const { id, passwordHash } = account;
  await tx.user.create({
    data: {
      id,
      name: account.name,
      email: account.email,
      role: account.role,
      mustChangePassword: true,
    },
  });
  await tx.account.create({
    data: {
      id: newId(),
      userId: id,
      accountId: id,
      providerId: "credential",
      password: passwordHash,
    },
  });
}

/** Saves an account's name and role while it still has `version`. */
export function updateStaffDetails(
  tx: Tx,
  id: string,
  version: number,
  data: { name: string; role: string },
): Promise<Result<unknown, RecordChanged>> {
  return versionedUpdate(tx.user, { id, version, data });
}

/** Bans an account while it is active, and bumps the version. */
export function banStaff(tx: Tx, id: string): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.user, {
    where: { id, banned: false },
    data: { banned: true, banReason: null, banExpires: null, version: { increment: 1 } },
  });
}

/** Lifts an account's ban while it has one, and bumps the version. */
export function unbanStaff(tx: Tx, id: string): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.user, {
    where: { id, banned: true },
    data: { banned: false, banReason: null, banExpires: null, version: { increment: 1 } },
  });
}

/** Ends every session of the account. */
export async function deleteSessions(tx: Tx, userId: string): Promise<void> {
  await tx.session.deleteMany({ where: { userId } });
}

/** Requires a password change at the account's next sign-in, and bumps the version. */
export async function requirePasswordChange(tx: Tx, id: string): Promise<void> {
  await tx.user.update({
    where: { id },
    data: { mustChangePassword: true, version: { increment: 1 } },
  });
}

/** Sets the account's credential password hash, creating the credential if it has none. */
export async function setPassword(tx: Tx, userId: string, passwordHash: string): Promise<void> {
  const credential = { userId, providerId: "credential" };
  const changed = await tx.account.updateMany({
    where: credential,
    data: { password: passwordHash },
  });
  if (changed.count === 0) {
    await tx.account.create({
      data: { id: newId(), accountId: userId, ...credential, password: passwordHash },
    });
  }
}

/**
 * Makes two lock-out checks wait for each other, so two admins cannot each
 * deactivate or demote the other at the same time and leave none.
 */
export async function lockAdmins(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('staff-active-admins'))`;
}

/** How many active admin accounts there are. */
export function activeAdminCount(tx: Tx): Promise<number> {
  return tx.user.count({ where: { role: ADMIN_ROLE, banned: false } });
}
