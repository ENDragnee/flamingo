import type { StaffRole } from "@waldo/contracts";
import type { CapabilityKey } from "./capability-catalog";

/**
 * A grant is a capability key, optionally narrowed to a scope
 * (`ticket.advance:bar`), or `*` for every capability.
 */
export type GrantKey = "*" | CapabilityKey | `${CapabilityKey}:${string}`;

/** What each role may do. Epic 1 task 3.1 fills in the non-admin roles. */
export const ROLE_GRANTS = {
  admin: ["*"],
  waiter: [],
  cashier: [],
  kitchen: [],
  bartender: [],
  front_desk: [],
  housekeeping: [],
} as const satisfies Record<StaffRole, readonly GrantKey[]>;

export interface CanOptions {
  /** Feature flags that are on. A capability with a flag that is off is refused. */
  flags?: ReadonlySet<string>;
  /** Scope to check, e.g. the station for `ticket.advance`. */
  scope?: string;
}
