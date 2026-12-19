import { AuthorizationError } from "./errors";
import type { DerivedRoles, Principal, Resource, ResourcePolicy, Rule } from "./policy";

export type DecisionReason =
  /** An allow rule matched and no deny rule did. */
  | "allowed"
  /** A deny rule matched. Deny always wins. */
  | "denied-by-rule"
  /** The kind has a policy, but no rule covers this principal and action. */
  | "no-matching-rule"
  /** No policy exists for the resource kind. */
  | "no-policy";

export interface Decision {
  allowed: boolean;
  reason: DecisionReason;
  kind: string;
  action: string;
  /** The rule that decided it, when one did and it has a name. */
  rule?: string;
}

export interface AuthorizerOptions<Role extends string = string> {
  policies: readonly ResourcePolicy<Role>[];
  derivedRoles?: DerivedRoles<Role>;
}

export interface Authorizer<Role extends string = string> {
  /** The full decision, with the reason and deciding rule. */
  check(principal: Principal<Role>, resource: Resource, action: string): Decision;
  /** Whether the action is allowed. */
  can(principal: Principal<Role>, resource: Resource, action: string): boolean;
  /** Returns quietly when allowed; throws `AuthorizationError` otherwise. */
  assert(principal: Principal<Role>, resource: Resource, action: string): void;
  /**
   * The actions allowed on a resource, out of `actions` or else the policy's
   * declared vocabulary. Use it to decide which buttons a screen shows.
   */
  allowedActions(
    principal: Principal<Role>,
    resource: Resource,
    actions?: readonly string[],
  ): string[];
}

function covers(list: readonly string[] | "*", value: string): boolean {
  return list === "*" || list.includes(value);
}

/**
 * Builds an in-process authorizer from typed policies. Every check runs in
 * this process with no network call, so there is no policy server to deploy
 * beside the app. Decisions are default-deny: a kind with no policy, or an
 * action no rule covers, is refused, and any matching deny rule wins.
 *
 * A condition that throws is treated as failing closed: it never allows, and
 * on a deny rule it denies.
 */
export function createAuthorizer<Role extends string>(
  options: AuthorizerOptions<Role>,
): Authorizer<Role> {
  const derivedRoles = options.derivedRoles ?? {};
  const byKind = new Map<string, ResourcePolicy<Role>>();

  for (const policy of options.policies) {
    if (byKind.has(policy.kind)) throw new Error(`Two policies for resource kind "${policy.kind}"`);
    for (const rule of policy.rules) {
      if (rule.actions !== "*" && rule.actions.length === 0) {
        throw new Error(`A rule in policy "${policy.kind}" lists no actions`);
      }
      if (rule.roles !== "*" && rule.roles.length === 0) {
        throw new Error(`A rule in policy "${policy.kind}" lists no roles`);
      }
      const vocabulary = policy.actions;
      if (vocabulary && rule.actions !== "*") {
        const unknown = rule.actions.filter((action) => !vocabulary.includes(action));
        if (unknown.length) {
          throw new Error(
            `Policy "${policy.kind}" has rules for unknown actions: ${unknown.join(", ")}`,
          );
        }
      }
    }
    byKind.set(policy.kind, policy);
  }

  function matches(
    rule: Rule<Role>,
    principal: Principal<Role>,
    resource: Resource,
    action: string,
  ): boolean {
    if (!covers(rule.actions, action)) return false;
    const context = { principal, resource, action };
    const failClosed = rule.effect === "deny";
    const holds = (test: () => boolean) => {
      try {
        return test();
      } catch {
        return failClosed;
      }
    };
    const roleMatches =
      rule.roles === "*" ||
      rule.roles.some((role) => {
        if ((principal.roles as readonly string[]).includes(role)) return true;
        const derived = derivedRoles[role];
        return derived !== undefined && holds(() => derived(context));
      });
    if (!roleMatches) return false;
    return rule.when === undefined || holds(() => rule.when!(context));
  }

  function check(principal: Principal<Role>, resource: Resource, action: string): Decision {
    const base = { kind: resource.kind, action };
    const policy = byKind.get(resource.kind);
    if (!policy) return { ...base, allowed: false, reason: "no-policy" };

    let allowedBy: Rule<Role> | undefined;
    for (const rule of policy.rules) {
      if (!matches(rule, principal, resource, action)) continue;
      if (rule.effect === "deny") {
        return {
          ...base,
          allowed: false,
          reason: "denied-by-rule",
          ...(rule.name && { rule: rule.name }),
        };
      }
      allowedBy ??= rule;
    }
    if (!allowedBy) return { ...base, allowed: false, reason: "no-matching-rule" };
    return {
      ...base,
      allowed: true,
      reason: "allowed",
      ...(allowedBy.name && { rule: allowedBy.name }),
    };
  }

  return {
    check,
    can: (principal, resource, action) => check(principal, resource, action).allowed,
    assert(principal, resource, action) {
      const decision = check(principal, resource, action);
      if (!decision.allowed) throw new AuthorizationError(decision);
    },
    allowedActions(principal, resource, actions) {
      const policy = byKind.get(resource.kind);
      const candidates = actions ?? policy?.actions ?? declaredActions(policy);
      return candidates.filter((action) => check(principal, resource, action).allowed);
    },
  };
}

function declaredActions<Role extends string>(policy: ResourcePolicy<Role> | undefined): string[] {
  if (!policy) return [];
  const actions = new Set<string>();
  for (const rule of policy.rules)
    if (rule.actions !== "*") for (const action of rule.actions) actions.add(action);
  return [...actions];
}
