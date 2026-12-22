import { createGuard, type Grant } from "@waldo/authz";
import { createStaffAccess, type PermissionKey, type StaffActor } from "@waldo/capabilities";

/** Staff for the route tests. Not exported from the package. */
export const actor = (
  id: string,
  role: string,
  grants: readonly Grant[] | "*",
  mustChangePassword = false,
): StaffActor => ({ id, role, grants, flags: new Set(), mustChangePassword });

/** A guard that signs in whoever's id is in the cookie: `session=<id>`. */
export const guardFor = (...staff: StaffActor[]) =>
  createGuard<StaffActor, PermissionKey>({
    access: createStaffAccess(),
    authenticate: async (headers) =>
      staff.find(({ id }) => headers.get("cookie") === `session=${id}`) ?? null,
  });

export const signedInAs = (id: string) => ({ cookie: `session=${id}` });
