import { AuthorizationError } from "./errors";
import type {
  AccessOptions,
  AccessRequest,
  Decision,
  Grant,
  ModuleDefinition,
  PermissionDefinition,
  Principal,
  Rule,
} from "./model";

export interface CreateAccessOptions<P extends Principal, Key extends string> {
  modules: Readonly<Record<string, ModuleDefinition>>;
  permissions: readonly (PermissionDefinition & { key: Key })[];
  rules?: readonly Rule<P, Key>[];
  /** The feature flags that are on for this principal. Needed when a module names a flag. */
  flagsOf?: (principal: P) => ReadonlySet<string>;
}

export interface Access<P extends Principal = Principal, Key extends string = string> {
  /** The full decision, with its reason and the rule that made it. */
  check(principal: P, permission: Key, options?: AccessOptions): Decision;
  can(principal: P, permission: Key, options?: AccessOptions): boolean;
  /** Returns quietly when allowed; throws `AuthorizationError` otherwise. */
  assert(principal: P, permission: Key, options?: AccessOptions): void;
}

const KEY = /^([a-z][a-z0-9-]*)\.[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/;

/** The module part of `module.resource.action`. */
export function moduleOf(permission: string): string {
  const name = KEY.exec(permission)?.[1];
  if (!name) throw new Error(`Permission "${permission}" is not module.resource.action`);
  return name;
}

/**
 * Builds the access check from the app's modules, permissions and rules
 * (DEC-0028). It is a pure function of its inputs, in this process: the
 * caller loads the principal's grants and flags beforehand.
 *
 * A request is allowed only when the permission exists, its module is on, no
 * deny rule applies, and the role grants it in scope or an allow rule does.
 * Mistakes in the definitions throw here, at start-up.
 */
export function createAccess<P extends Principal, Key extends string>(
  options: CreateAccessOptions<P, Key>,
): Access<P, Key> {
  const { modules, rules = [], flagsOf } = options;
  const permissions = new Map<
    string,
    { module: string; flag?: string; scopes?: readonly string[] }
  >();

  for (const { key, scopes } of options.permissions) {
    const owner = moduleOf(key);
    const definition = Object.hasOwn(modules, owner) ? modules[owner] : undefined;
    if (!definition) throw new Error(`Permission "${key}" names an unknown module`);
    if (permissions.has(key)) throw new Error(`Permission "${key}" is declared twice`);
    if (scopes?.length === 0) throw new Error(`Permission "${key}" has an empty list of scopes`);
    if (definition.flag !== undefined && !flagsOf) {
      throw new Error(`Module "${owner}" has a flag, so flagsOf is required`);
    }
    permissions.set(key, {
      module: owner,
      ...(definition.flag !== undefined && { flag: definition.flag }),
      ...(scopes && { scopes }),
    });
  }

  const names = new Set<string>();
  for (const rule of rules) {
    if (names.has(rule.name)) throw new Error(`Two rules are named "${rule.name}"`);
    names.add(rule.name);
    if (rule.permissions !== "*" && rule.permissions.length === 0) {
      throw new Error(`Rule "${rule.name}" lists no permissions`);
    }
    const named = [...(rule.permissions === "*" ? [] : rule.permissions), ...(rule.except ?? [])];
    const unknown = named.filter((key) => !permissions.has(key));
    if (unknown.length) {
      throw new Error(`Rule "${rule.name}" names unknown permissions: ${unknown.join(", ")}`);
    }
  }
  const denyRules = rules.filter((rule) => rule.effect === "deny");
  const allowRules = rules.filter((rule) => rule.effect === "allow");

  function applies(rule: Rule<P, Key>, request: AccessRequest<P, Key>): boolean {
    if (rule.permissions !== "*" && !rule.permissions.includes(request.permission)) return false;
    if (rule.except?.includes(request.permission)) return false;
    try {
      return rule.when?.(request) ?? true;
    } catch {
      return rule.effect === "deny";
    }
  }

  function check(principal: P, key: Key, accessOptions: AccessOptions = {}): Decision {
    const { scope } = accessOptions;
    const base = { permission: key, ...(scope !== undefined && { scope }) };
    const permission = permissions.get(key);
    if (!permission) return { ...base, allowed: false, reason: "unknown-permission" };

    const decision = { ...base, module: permission.module };
    if (permission.flag !== undefined && !flagsOf?.(principal).has(permission.flag)) {
      return { ...decision, allowed: false, reason: "module-off" };
    }
    // Before the scope and the grant, so a caller held back by a rule is told
    // so whatever they asked for.
    const request = { ...accessOptions, principal, permission: key };
    const denied = denyRules.find((rule) => applies(rule, request));
    if (denied) {
      return {
        ...decision,
        allowed: false,
        reason: "denied-by-rule",
        rule: denied.name,
        ...(denied.refusal && { refusal: denied.refusal }),
      };
    }
    if (permission.scopes ? !permission.scopes.includes(scope ?? "") : scope !== undefined) {
      return { ...decision, allowed: false, reason: "invalid-scope" };
    }

    const held = grantsFor(principal, key);
    if (held === "*" || held.some((grant) => grant.scope == null || grant.scope === scope)) {
      return { ...decision, allowed: true, reason: "allowed" };
    }
    const allowed = allowRules.find((rule) => applies(rule, request));
    if (allowed) return { ...decision, allowed: true, reason: "allowed", rule: allowed.name };
    return { ...decision, allowed: false, reason: held.length ? "out-of-scope" : "not-granted" };
  }

  return {
    check,
    can: (principal, permission, accessOptions) =>
      check(principal, permission, accessOptions).allowed,
    assert(principal, permission, accessOptions) {
      const decision = check(principal, permission, accessOptions);
      if (!decision.allowed) throw new AuthorizationError(decision);
    },
  };
}

function grantsFor(principal: Principal, permission: string): readonly Grant[] | "*" {
  if (principal.grants === "*") return "*";
  return principal.grants.filter((grant) => grant.permission === permission);
}
