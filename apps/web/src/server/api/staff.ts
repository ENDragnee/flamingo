import type { StaffModuleDeps } from "@waldo/api";
import { hashPassword } from "@waldo/auth/server";
import { createCore } from "@waldo/core";
import {
  addStaff,
  createRole,
  deleteRole,
  listRoles,
  listStaff,
  reactivateStaff,
  resetStaffPassword,
  updateRole,
} from "@waldo/core/staff";
import { contextFor } from "@/server/context";

/** Wires the listeners between modules once (EPIC-02/D10); `update` and `deactivate` run them. */
const core = createCore();

/**
 * The staff module's use cases for `@waldo/api` (EPIC-11/D5). Its wiring is
 * moved here as it was; FEATURE-1102 moves the module itself.
 */
export const staff: StaffModuleDeps = {
  staff: {
    list: (actor) => listStaff(contextFor(actor)),
    create: (actor, input, headers) => addStaff(contextFor(actor, headers), hashPassword, input),
    update: (actor, id, input, headers) => core.staff.update(contextFor(actor, headers), id, input),
    deactivate: (actor, id, headers) => core.staff.deactivate(contextFor(actor, headers), id),
    reactivate: (actor, id, headers) => reactivateStaff(contextFor(actor, headers), id),
    resetPassword: (actor, id, input, headers) =>
      resetStaffPassword(contextFor(actor, headers), hashPassword, id, input),
  },
  roles: {
    list: (actor) => listRoles(contextFor(actor)),
    create: (actor, input, headers) => createRole(contextFor(actor, headers), input),
    update: (actor, key, input, headers) => updateRole(contextFor(actor, headers), key, input),
    remove: (actor, key, headers) => deleteRole(contextFor(actor, headers), key),
  },
};
