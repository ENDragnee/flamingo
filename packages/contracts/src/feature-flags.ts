import { z } from "zod";

/**
 * Flamingo's feature flags. Each one switches a part of the app on or off
 * for everyone, a role or a user, without a deploy (ARCH-006 §9). `default`
 * holds until an admin stores the flag; `FEATURE_FLAGS` in env turns a
 * default on for one deployment.
 */
export const FEATURE_FLAGS = {
  stock: {
    description: "Stock tracking: receiving, counts, waste and servings left (EPIC-09)",
    default: false,
  },
} as const satisfies Record<string, { description: string; default: boolean }>;

export type FeatureFlagKey = keyof typeof FEATURE_FLAGS;
export const FEATURE_FLAG_KEYS = Object.keys(FEATURE_FLAGS) as FeatureFlagKey[];

export const featureFlagKeyEnum = z
  .enum(FEATURE_FLAG_KEYS as [FeatureFlagKey, ...FeatureFlagKey[]])
  .meta({
    id: "FeatureFlagKey",
  });

/** One evaluated flag, for the signed-in caller. */
export const effectiveFlagSchema = z
  .object({ key: z.string(), enabled: z.boolean() })
  .meta({ id: "EffectiveFlag" });
