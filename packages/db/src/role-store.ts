import type { Db } from "./client";

/** A role with what it holds. Grants are as stored: the code decides which still mean anything. */
export interface StoredRole {
  key: string;
  name: string;
  grants: { permission: string; scope: string | null }[];
}

/** Reads one role with its grants, or `null` when there is none with that key. */
export function createRoleStore(db: Db): { find(key: string): Promise<StoredRole | null> } {
  return {
    async find(key) {
      const role = await db.role.findUnique({ where: { key }, include: { permissions: true } });
      if (!role) return null;
      return {
        key: role.key,
        name: role.name,
        grants: role.permissions.map(({ permission, scope }) => ({ permission, scope })),
      };
    },
  };
}
