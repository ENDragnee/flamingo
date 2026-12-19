import type { StaffRole } from "@waldo/contracts";
import {
  createAuthorizer,
  type Authorizer,
  type Principal,
  type ResourcePolicy,
  type Rule,
} from "@waldo/authz";
import { CAPABILITY_CATALOG, type CapabilityDefinition } from "./capability-catalog";
import { ROLE_GRANTS } from "./role-grants";

/**
 * A capability key names a resource kind and an action: `round.approve` is
 * action `approve` on kind `round`, and `menu.mark-sold-out` is
 * `mark-sold-out` on `menu`.
 */
export function splitCapability(key: string): { kind: string; action: string } {
  const dot = key.indexOf(".");
  if (dot <= 0 || dot === key.length - 1)
    throw new Error(`Capability key "${key}" is not <kind>.<action>`);
  return { kind: key.slice(0, dot), action: key.slice(dot + 1) };
}

/** The catalog and grants to build from; the defaults are Flamingo's. Tests pass their own. */
export interface CapabilitySource {
  catalog: readonly CapabilityDefinition[];
  grants: Readonly<Record<StaffRole, readonly string[]>>;
}

export interface CapabilityPolicyOptions {
  /** Feature flags that are on. A capability whose flag is off is denied to everyone, admin included. */
  flags?: ReadonlySet<string>;
  /**
   * Reads the flags that are on for this principal, when flags differ per
   * user or role (`@waldo/feature-flags` targets). The app evaluates them
   * when it authenticates and puts them on the principal, since rules run
   * synchronously. Takes precedence over `flags`.
   */
  flagsOf?: (principal: Principal<StaffRole>) => ReadonlySet<string>;
}

/**
 * The catalog and role grants as `@waldo/authz` policies, one per resource
 * kind. A scoped grant (`ticket.advance:bar`) allows the action only on a
 * resource whose `scope` attribute is that value, or on one with no scope
 * (which asks "for any scope?", as navigation does).
 *
 * Rules about a specific record (only the bill's owner sends a round) are
 * added to these policies by the core module that owns the record.
 */
export function capabilityPolicies(
  options: CapabilityPolicyOptions = {},
  source: CapabilitySource = { catalog: CAPABILITY_CATALOG, grants: ROLE_GRANTS },
): ResourcePolicy<StaffRole>[] {
  const byKind = new Map<string, { actions: string[]; rules: Rule<StaffRole>[] }>();
  const policyFor = (kind: string) => {
    let policy = byKind.get(kind);
    if (!policy) byKind.set(kind, (policy = { actions: [], rules: [] }));
    return policy;
  };

  for (const capability of source.catalog) {
    const { kind, action } = splitCapability(capability.key);
    const policy = policyFor(kind);
    policy.actions.push(action);
    const flag = capability.flag;
    if (flag !== undefined && options.flagsOf) {
      const flagsOf = options.flagsOf;
      policy.rules.push({
        name: `flag-off:${flag}`,
        effect: "deny",
        roles: "*",
        actions: [action],
        when: ({ principal }) => !flagsOf(principal).has(flag),
      });
    } else if (flag !== undefined && !options.flags?.has(flag)) {
      policy.rules.push({
        name: `flag-off:${flag}`,
        effect: "deny",
        roles: "*",
        actions: [action],
      });
    }
  }

  for (const [role, grants] of Object.entries(source.grants) as [StaffRole, readonly string[]][]) {
    for (const grant of grants) {
      if (grant === "*") {
        for (const policy of byKind.values())
          policy.rules.push({ name: `${role}:*`, roles: [role], actions: "*" });
        continue;
      }
      const [key, scope] = grant.split(":") as [string, string | undefined];
      const { kind, action } = splitCapability(key);
      policyFor(kind).rules.push({
        name: `${role}:${grant}`,
        roles: [role],
        actions: [action],
        ...(scope !== undefined && {
          when: ({ resource }) =>
            resource.attributes?.scope === undefined || resource.attributes.scope === scope,
        }),
      });
    }
  }

  return [...byKind].map(([kind, policy]) => ({ kind, ...policy }));
}

/** An authorizer over the capability policies, plus any record rules the caller adds. */
export function createCapabilityAuthorizer(
  options: CapabilityPolicyOptions & { extraRules?: Record<string, Rule<StaffRole>[]> } = {},
  source?: CapabilitySource,
): Authorizer<StaffRole> {
  const policies = capabilityPolicies(options, source).map((policy) => ({
    ...policy,
    rules: [...policy.rules, ...(options.extraRules?.[policy.kind] ?? [])],
  }));
  return createAuthorizer<StaffRole>({ policies });
}
