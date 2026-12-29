import { FEATURE_FLAG_KEYS, FEATURE_FLAGS, type FeatureFlagKey } from "@waldo/contracts";
import { createFeatureFlagStore, currentTx } from "@waldo/db";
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
    // Inside a transaction, through it: a flag read there (stock tracking in
    // the ledger, EPIC-09/D10) must not wait for a second connection while
    // the transaction holds locks others wait on.
    find: (key) => createFeatureFlagStore(currentTx()?.tx ?? db).find(key),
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

/** The flags the public site reads (EPIC-08/D7). */
export const GUEST_FLAG_KEYS = ["requests", "inn", "lounge"] as const satisfies FeatureFlagKey[];
export type GuestFlagKey = (typeof GUEST_FLAG_KEYS)[number];

/**
 * A flag for the venue as a whole (EPIC-09/D10): evaluated with no subject,
 * so no role or person target matches and the flag answers its own on/off,
 * window and default (ARCH-006 §9). Stock tracking follows it, so it never
 * depends on who marked a ticket ready.
 */
export function venueFlag(key: FeatureFlagKey): Promise<boolean> {
  return isFlagEnabled(key, {});
}

/**
 * A flag for a guest, who has no user and no role (EPIC-08/D7): the venue's
 * value (`venueFlag`). `ApiDeps.guestFlag`.
 */
export function guestFlag(key: FeatureFlagKey): Promise<boolean> {
  return venueFlag(key);
}

/** `requests`, `inn` and `lounge` as a guest sees them, for the public pages. */
export async function guestFlags(): Promise<Record<GuestFlagKey, boolean>> {
  const values = await Promise.all(GUEST_FLAG_KEYS.map((key) => guestFlag(key)));
  return Object.fromEntries(GUEST_FLAG_KEYS.map((key, i) => [key, values[i]!])) as Record<
    GuestFlagKey,
    boolean
  >;
}
