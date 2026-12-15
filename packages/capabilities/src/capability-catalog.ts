/**
 * Every operation staff can perform, declared once. The API refuses an
 * operation the actor's role is not granted (`ROLE_GRANTS`), and the web app
 * hides it; both read this file, so they cannot disagree.
 *
 * A capability is a user-facing operation, not an API route. Add it here
 * before gating an endpoint with it or showing it in the navigation.
 * Epic 1 task 3.1 fills in the full catalog.
 */
export interface CapabilityDefinition {
  key: string;
  /** The core module that owns the operation (docs/architecture §5). */
  module: CapabilityModule;
  name: string;
  /** The screen this capability opens, if it is a navigation entry. */
  screen?: string;
  /** A feature flag from `FEATURE_FLAGS`; while it is off the capability is hidden and refused. */
  flag?: string;
}

export const CAPABILITY_MODULES = [
  "staff",
  "settings",
  "menu",
  "venue",
  "service",
  "billing",
  "lounge",
  "inn",
  "stock",
  "requests",
  "reporting",
] as const;

export type CapabilityModule = (typeof CAPABILITY_MODULES)[number];

export const CAPABILITY_CATALOG = [
  { key: "staff.manage", module: "staff", name: "Manage staff accounts", screen: "/admin/staff" },
  { key: "audit.view", module: "staff", name: "View the audit log", screen: "/admin/audit" },
] as const satisfies readonly CapabilityDefinition[];

export type CapabilityKey = (typeof CAPABILITY_CATALOG)[number]["key"];

export const CAPABILITY_BY_KEY: ReadonlyMap<string, CapabilityDefinition> = new Map(
  CAPABILITY_CATALOG.map((c) => [c.key, c]),
);

export function capabilityForKey(key: string): CapabilityDefinition | undefined {
  return CAPABILITY_BY_KEY.get(key);
}

export function capabilitiesForModule(module: CapabilityModule): CapabilityDefinition[] {
  return CAPABILITY_CATALOG.filter((c) => c.module === module);
}
