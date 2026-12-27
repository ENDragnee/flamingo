import { conditionalUpdate, type Db, type Prisma, type RecordChanged, type Tx } from "@waldo/db";
import type { Result } from "@waldo/shared";
import type { RoleGrant } from "../domain/role-grants";

export const ROLE_SELECT = {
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
export type RoleRow = Prisma.RoleGetPayload<{ select: typeof ROLE_SELECT }>;

/** Every role, system roles first, then by name. */
export function roleRows(db: Db | Tx): Promise<RoleRow[]> {
  return db.role.findMany({
    select: ROLE_SELECT,
    orderBy: [{ system: "desc" }, { name: "asc" }],
  });
}

export function findRole(db: Db | Tx, key: string): Promise<RoleRow | null> {
  return db.role.findUnique({ where: { key }, select: ROLE_SELECT });
}

export function getRole(db: Db | Tx, key: string): Promise<RoleRow> {
  return db.role.findUniqueOrThrow({ where: { key }, select: ROLE_SELECT });
}

/** The key of the role with this name, or `null`. `name` is citext, so this compares without case. */
export async function roleKeyByName(tx: Tx, name: string): Promise<string | null> {
  const found = await tx.role.findUnique({ where: { name }, select: { key: true } });
  return found?.key ?? null;
}

/** Whether a role has this key. */
export async function roleKeyTaken(tx: Tx, key: string): Promise<boolean> {
  return (await tx.role.count({ where: { key } })) !== 0;
}

/** Whether exactly one role has this key. */
export async function roleExists(tx: Tx, key: string): Promise<boolean> {
  return (await tx.role.count({ where: { key } })) === 1;
}

/** Creates a custom role with these grants. */
export async function insertRole(
  tx: Tx,
  role: { key: string; name: string; grants: RoleGrant[] },
): Promise<void> {
  await tx.role.create({
    data: { key: role.key, name: role.name, system: false, permissions: { create: role.grants } },
  });
}

/** Renames a role while it still has `version`, and bumps the version. */
export function renameRole(
  tx: Tx,
  key: string,
  version: number,
  name: string,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.role, {
    where: { key, version },
    data: { name, version: { increment: 1 } },
  });
}

/** Replaces a role's grants. */
export async function replaceGrants(tx: Tx, key: string, grants: RoleGrant[]): Promise<void> {
  await tx.rolePermission.deleteMany({ where: { roleKey: key } });
  await tx.rolePermission.createMany({
    data: grants.map((grant) => ({ ...grant, roleKey: key })),
  });
}

/**
 * Holds the role's row until commit, so no account is moved onto it
 * meanwhile (the foreign key would refuse a delete anyway).
 */
export async function lockRole(tx: Tx, key: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "Role" WHERE "key" = ${key} FOR UPDATE`;
}

export async function deleteRoleRow(tx: Tx, key: string): Promise<void> {
  await tx.role.delete({ where: { key } });
}

/** The ids of every account holding the role, active and deactivated. */
export async function roleHolders(tx: Tx, key: string): Promise<string[]> {
  const holders = await tx.user.findMany({ where: { role: key }, select: { id: true } });
  return holders.map(({ id }) => id);
}
