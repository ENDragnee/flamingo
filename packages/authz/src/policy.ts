/**
 * Who is asking. `roles` usually holds one role, but the engine accepts
 * several so the package fits apps that allow more than one.
 */
export interface Principal<Role extends string = string> {
  id: string;
  roles: readonly Role[];
  attributes?: Readonly<Record<string, unknown>>;
}

/** What is being acted on. `attributes` carry the facts rules test, such as an owner id. */
export interface Resource<Kind extends string = string> {
  kind: Kind;
  id?: string;
  attributes?: Readonly<Record<string, unknown>>;
}

export interface RuleContext<Role extends string = string> {
  principal: Principal<Role>;
  resource: Resource;
  action: string;
}

export type Condition<Role extends string = string> = (context: RuleContext<Role>) => boolean;

/**
 * A role that a principal holds only for a given resource, decided by a
 * condition. `owner: ({ principal, resource }) => resource.attributes?.ownerId === principal.id`
 * lets a rule grant `edit` to `owner` without repeating the test.
 */
export type DerivedRoles<Role extends string = string> = Readonly<Record<string, Condition<Role>>>;

export interface Rule<Role extends string = string> {
  /** Shown in decisions, so a refusal can say which rule decided it. */
  name?: string;
  /** `deny` rules win over `allow` rules. Defaults to `allow`. */
  effect?: "allow" | "deny";
  /** Actions this rule covers, or `"*"` for every action on the resource. */
  actions: readonly string[] | "*";
  /** Roles (or derived roles) this rule covers, or `"*"` for any signed-in principal. */
  roles: readonly string[] | "*";
  /** An extra test on this request. The rule applies only when it returns true. */
  when?: Condition<Role>;
}

export interface ResourcePolicy<Role extends string = string> {
  /** The resource kind this policy governs. One policy per kind. */
  kind: string;
  /**
   * The actions that exist on this kind. Optional; when given, a rule naming
   * any other action is a mistake and `createAuthorizer` throws.
   */
  actions?: readonly string[];
  rules: readonly Rule<Role>[];
}

/** Type helper: lets TypeScript check rule shapes without widening role names. */
export function definePolicy<Role extends string>(
  policy: ResourcePolicy<Role>,
): ResourcePolicy<Role> {
  return policy;
}
