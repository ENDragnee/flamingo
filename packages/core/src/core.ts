import type { UpdateStaff } from "@waldo/contracts";
import type { Ctx } from "./context";
import { createStaffListeners, deactivateStaff, onWaiterRoleLost, updateStaff } from "./staff";
import { unassignWaiter } from "./venue";

/**
 * Wires the modules' listeners once, at start-up (EPIC-02/D10), so `staff`
 * never imports the modules that react to it. Use cases that run
 * listeners are reached through here; the rest are imported directly.
 */
export function createCore() {
  const staffListeners = createStaffListeners();
  onWaiterRoleLost(staffListeners, unassignWaiter);

  return {
    staff: {
      update: (ctx: Ctx, id: string, input: UpdateStaff) =>
        updateStaff(ctx, staffListeners, id, input),
      deactivate: (ctx: Ctx, id: string) => deactivateStaff(ctx, staffListeners, id),
    },
  };
}

export type Core = ReturnType<typeof createCore>;
