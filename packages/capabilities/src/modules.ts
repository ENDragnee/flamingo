import type { ModuleDefinition } from "@waldo/authz";
import type { FeatureFlagKey } from "@waldo/contracts";

/**
 * The parts of Flamingo, one per core module (ARCH-003). A module without a
 * flag is required and cannot be switched off; the others follow their flag
 * in the feature-flag admin (EPIC-01/D10).
 */
export const MODULES = {
  staff: { name: "Staff" },
  settings: { name: "Settings" },
  menu: { name: "Menu" },
  venue: { name: "Tables" },
  service: { name: "Service" },
  billing: { name: "Billing" },
  lounge: { name: "Lounge reservations", flag: "lounge" },
  inn: { name: "Inn", flag: "inn" },
  stock: { name: "Stock", flag: "stock" },
  requests: { name: "Website requests", flag: "requests" },
  reporting: { name: "Reports", flag: "reporting" },
} as const satisfies Record<string, ModuleDefinition & { flag?: FeatureFlagKey }>;

export type ModuleKey = keyof typeof MODULES;
