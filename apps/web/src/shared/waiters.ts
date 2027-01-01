import type { StaffMember } from "@waldo/api-client";

/** A waiter who can serve a table. */
export type Waiter = Pick<StaffMember, "id" | "name">;

/** Who can be given tables and bills, by name (EPIC-02/D9, DEC-0035). */
export const activeWaiters = (staff: readonly StaffMember[]): Waiter[] =>
  staff
    .filter(({ role, status }) => role.key === "waiter" && status === "active")
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
