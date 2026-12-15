import type { StaffRole } from "@waldo/contracts";
import {
  CAPABILITY_CATALOG,
  capabilityForKey,
  type CapabilityDefinition,
  type CapabilityKey,
} from "./capability-catalog";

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

function flagIsOn(capability: CapabilityDefinition, flags?: ReadonlySet<string>): boolean {
  return capability.flag === undefined || (flags?.has(capability.flag) ?? false);
}

/** May `role` perform `key`? Unknown keys are always refused. */
export function can(role: StaffRole, key: CapabilityKey, options: CanOptions = {}): boolean {
  const capability = capabilityForKey(key);
  if (!capability || !flagIsOn(capability, options.flags)) return false;
  const grants: readonly string[] = ROLE_GRANTS[role];
  return grants.some(
    (grant) =>
      grant === "*" ||
      grant === key ||
      (options.scope !== undefined && grant === `${key}:${options.scope}`) ||
      (options.scope === undefined && grant.startsWith(`${key}:`)),
  );
}

/** The navigation entries a role sees, in catalog order. */
export function screensFor(role: StaffRole, options: CanOptions = {}): CapabilityDefinition[] {
  return CAPABILITY_CATALOG.filter(
    (c): c is (typeof CAPABILITY_CATALOG)[number] & { screen: string } =>
      "screen" in c && can(role, c.key, options),
  );
}
