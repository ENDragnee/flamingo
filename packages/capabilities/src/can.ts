import type { StaffRole } from "@waldo/contracts";
import type { Authorizer } from "@waldo/authz";
import {
  CAPABILITY_CATALOG,
  capabilityForKey,
  type CapabilityDefinition,
  type CapabilityKey,
} from "./capability-catalog";
import { createCapabilityAuthorizer, splitCapability } from "./policies";
import type { CanOptions } from "./role-grants";

/** May `role` perform `key`? Unknown keys are always refused. Built on `@waldo/authz`. */
export function can(role: StaffRole, key: CapabilityKey, options: CanOptions = {}): boolean {
  if (!capabilityForKey(key)) return false;
  const { kind, action } = splitCapability(key);
  return authorizerFor(options.flags).can(
    { id: "", roles: [role] },
    { kind, ...(options.scope !== undefined && { attributes: { scope: options.scope } }) },
    action,
  );
}

const authorizers = new Map<string, Authorizer<StaffRole>>();

/** One authorizer per set of flags; flags change only with a deploy, so this stays small. */
function authorizerFor(flags?: ReadonlySet<string>): Authorizer<StaffRole> {
  const cacheKey = [...(flags ?? [])].toSorted().join(",");
  let authorizer = authorizers.get(cacheKey);
  if (!authorizer) authorizers.set(cacheKey, (authorizer = createCapabilityAuthorizer({ flags })));
  return authorizer;
}

/** The navigation entries a role sees, in catalog order. */
export function screensFor(role: StaffRole, options: CanOptions = {}): CapabilityDefinition[] {
  return CAPABILITY_CATALOG.filter(
    (c): c is (typeof CAPABILITY_CATALOG)[number] & { screen: string } =>
      "screen" in c && can(role, c.key, options),
  );
}
