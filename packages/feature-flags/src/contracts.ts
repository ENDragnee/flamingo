import { z } from "zod";

/** Lowercase words joined by dots, underscores or hyphens: `stock`, `payments.mpesa`. */
export const featureFlagKeySchema = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .regex(
    /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/,
    "Use lowercase letters, numbers, dots, underscores or hyphens",
  );

/** What a target names: one user, or everyone holding a role. */
export const FEATURE_FLAG_TARGET_TYPES = ["user", "role"] as const;
export const featureFlagTargetTypeSchema = z.enum(FEATURE_FLAG_TARGET_TYPES);
export type FeatureFlagTargetType = (typeof FEATURE_FLAG_TARGET_TYPES)[number];

/** Who a flag is evaluated for. Empty for a check that is not about one person (a job). */
export interface FeatureFlagContext {
  userId?: string;
  roles?: readonly string[];
}

export interface FeatureFlagTarget {
  targetType: FeatureFlagTargetType;
  /** A user id or a role name. */
  subjectId: string;
  value: boolean;
}

/** A stored boolean flag. */
export interface FeatureFlagDefinition {
  key: string;
  /** Off means every evaluation answers `defaultValue`, targets ignored. */
  enabled: boolean;
  defaultValue: boolean;
  /** Targets apply only from `startsAt` and before `endsAt`, when set. */
  startsAt?: Date | null;
  endsAt?: Date | null;
  targets: readonly FeatureFlagTarget[];
}

/** One evaluated flag, as the browser receives it. */
export interface EffectiveFlag {
  key: string;
  enabled: boolean;
}

/** Answers flags for a context. The app implements it over its storage. */
export interface FeatureFlagResolver {
  isEnabled(key: string, defaultValue: boolean, context: FeatureFlagContext): Promise<boolean>;
}
