import { FEATURE_FLAG_KEYS, FEATURE_FLAGS, type FeatureFlagKey } from "@waldo/contracts";
import { createFeatureFlagStore } from "@waldo/db";
import {
  createDefinitionResolver,
  type EffectiveFlag,
  type FeatureFlagContext,
} from "@waldo/feature-flags";
import { createFeatureFlagRuntime } from "@waldo/feature-flags/server";
import { systemClock } from "@waldo/shared";
import { env } from "@/env";
import { db } from "./db";

/** A flag's default for this deployment: on when `FEATURE_FLAGS` lists it, else as declared. */
export function defaultFor(key: FeatureFlagKey): boolean {
  return env.FEATURE_FLAGS.includes(key) || FEATURE_FLAGS[key].default;
}

const globalForFlags = globalThis as unknown as {
  flamingoFlags?: ReturnType<typeof createFeatureFlagRuntime>;
};

/**
 * Flamingo's feature flags through OpenFeature (ARCH-006 §9): the stored
 * flag and its targets when an admin has set one, else the deployment default.
 */
const runtime = (globalForFlags.flamingoFlags ??= createFeatureFlagRuntime({
  domain: "flamingo",
  resolver: createDefinitionResolver({
    find: createFeatureFlagStore(db).find,
    now: () => systemClock.now(),
  }),
}));

export function isFlagEnabled(key: FeatureFlagKey, context: FeatureFlagContext): Promise<boolean> {
  return runtime.client.isEnabled(key, defaultFor(key), context);
}

/** Every declared flag for one person, as the browser receives them. */
export async function effectiveFlags(context: FeatureFlagContext): Promise<EffectiveFlag[]> {
  return Promise.all(
    FEATURE_FLAG_KEYS.map(async (key) => ({ key, enabled: await isFlagEnabled(key, context) })),
  );
}

/** The keys that are on for one person. */
export async function enabledFlags(
  context: FeatureFlagContext,
): Promise<ReadonlySet<FeatureFlagKey>> {
  const flags = await effectiveFlags(context);
  return new Set(flags.filter((flag) => flag.enabled).map((flag) => flag.key as FeatureFlagKey));
}
