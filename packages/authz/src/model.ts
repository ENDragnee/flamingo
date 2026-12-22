/**
 * A part of the app. One that names a `flag` is switchable: it is on for a
 * principal only while that flag is. One without is always on.
 */
export interface ModuleDefinition {
  name: string;
  flag?: string;
}

/** One operation, keyed `module.resource.action` (`service.round.approve`). */
export interface PermissionDefinition {
  key: string;
  /** What it lets someone do, in their words. */
  name: string;
  /**
   * The parts the operation can be granted for separately, such as the
   * stations `bar` and `kitchen`. A check of a scoped permission names one.
   */
  scopes?: readonly string[];
}

/** A permission a role holds. Without a scope it covers every scope. */
export interface Grant {
  permission: string;
  scope?: string | null;
}

/** Who is asking, with what their role holds already loaded. */
export interface Principal {
  id: string;
  /** The key of the one role the account has. */
  role: string;
  /** `"*"` holds every permission, those added later included. */
  grants: readonly Grant[] | "*";
  attributes?: Readonly<Record<string, unknown>>;
}

/** What is being acted on. `attributes` carry the facts rules test, such as an owner id. */
export interface Resource {
  kind: string;
  id?: string;
  attributes?: Readonly<Record<string, unknown>>;
}

/** The parts of a check besides who and what permission. */
export interface AccessOptions {
  /** Required for a permission that declares scopes. */
  scope?: string;
  resource?: Resource;
  /** Facts about the request that rules compare: an amount, the time, a limit from settings. */
  context?: Readonly<Record<string, unknown>>;
}

export interface AccessRequest<
  P extends Principal = Principal,
  Key extends string = string,
> extends AccessOptions {
  principal: P;
  permission: Key;
}

/**
 * A typed condition in code. A `deny` rule refuses whatever the role holds; an
 * `allow` rule grants without the role holding it. Rules never lift a deny or
 * turn on a module.
 */
export interface Rule<P extends Principal = Principal, Key extends string = string> {
  /** Named in decisions and the audit log. */
  name: string;
  effect: "allow" | "deny";
  permissions: readonly Key[] | "*";
  /** Permissions `"*"` leaves out. */
  except?: readonly Key[];
  /** Applies the rule only when true. When it throws, a deny rule refuses and an allow rule does not allow. */
  when?: (request: AccessRequest<P, Key>) => boolean;
  /** What a refused caller is told, when the reason is theirs to act on. Otherwise the refusal is generic. */
  refusal?: Refusal;
}

export interface Refusal {
  message: string;
  details?: Readonly<Record<string, unknown>>;
}

export type DecisionReason =
  /** The role holds the permission, or an allow rule gave it, and nothing refused. */
  | "allowed"
  /** The code declares no such permission. */
  | "unknown-permission"
  /** The permission's module is switched off for this principal. */
  | "module-off"
  /** A deny rule applies. */
  | "denied-by-rule"
  /** The permission has scopes and the check named none of them. */
  | "invalid-scope"
  /** The role holds the permission, for another scope. */
  | "out-of-scope"
  /** Neither the role nor a rule gives it. */
  | "not-granted";

export interface Decision {
  allowed: boolean;
  reason: DecisionReason;
  permission: string;
  scope?: string;
  /** The module that owns the permission; absent when the permission is unknown. */
  module?: string;
  /** The rule that decided it, when one did. */
  rule?: string;
  refusal?: Refusal;
}
