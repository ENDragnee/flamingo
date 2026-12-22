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
  lounge: { description: "Lounge table reservations (EPIC-05)", default: true },
  inn: { description: "Rooms, bookings and housekeeping (EPIC-06)", default: true },
  requests: { description: "Room requests from the public website (EPIC-08)", default: true },
  reporting: { description: "Admin dashboard and reports (EPIC-07)", default: true },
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

/** One user, or everyone with a role, for whom a flag answers `value`. */
export const featureFlagTargetSchema = z
  .object({
    targetType: z.enum(["user", "role"]),
    /** A user id or a role key. */
    subjectId: z.string().min(1).max(100),
    value: z.boolean(),
  })
  .meta({ id: "FeatureFlagTarget" });

const flagSettings = {
  /** Off: every evaluation answers `defaultValue`, targets ignored. */
  enabled: z.boolean(),
  defaultValue: z.boolean(),
  /** Targets apply only from `startsAt` and before `endsAt`, when set. */
  startsAt: z.iso.datetime({ offset: true }).nullable(),
  endsAt: z.iso.datetime({ offset: true }).nullable(),
  targets: z.array(featureFlagTargetSchema).max(200),
};

/** Replaces a flag's stored settings, targets included. */
export const updateFeatureFlagSchema = z
  .object({
    ...flagSettings,
    /** The version the editor loaded; `null` when the flag had no stored settings. */
    version: z.int().nonnegative().nullable(),
  })
  .superRefine(({ startsAt, endsAt, targets }, context) => {
    if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
      context.addIssue({ code: "custom", path: ["endsAt"], message: "Must be after the start" });
    }
    const seen = new Set<string>();
    targets.forEach(({ targetType, subjectId }, index) => {
      const key = `${targetType}:${subjectId}`;
      if (seen.has(key)) {
        context.addIssue({
          code: "custom",
          path: ["targets", index, "subjectId"],
          message: "Already listed",
        });
      }
      seen.add(key);
    });
  })
  .meta({ id: "UpdateFeatureFlag" });
export type UpdateFeatureFlag = z.infer<typeof updateFeatureFlagSchema>;

/** A flag as admin sees it: its stored settings, or `null` while it follows the default. */
export const featureFlagSchema = z
  .object({
    key: featureFlagKeyEnum,
    description: z.string(),
    /** What it answers while nothing is stored. */
    deploymentDefault: z.boolean(),
    stored: z.object({ ...flagSettings, version: z.int() }).nullable(),
  })
  .meta({ id: "FeatureFlag" });
export type FeatureFlagView = z.infer<typeof featureFlagSchema>;
