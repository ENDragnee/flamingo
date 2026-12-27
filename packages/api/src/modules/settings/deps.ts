import type { StaffActor } from "@waldo/capabilities";
import type { FeatureFlagKey, FeatureFlagView, UpdateFeatureFlag } from "@waldo/contracts";
import type { EffectiveFlag } from "@waldo/feature-flags";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "../../deps";

/**
 * Feature flags: each person's effective flags and the admin screen's list
 * and edit. `headers` are the request's, for the audit entry.
 */
export interface FeatureFlagDeps {
  /** Every declared flag, evaluated for one person (`@waldo/feature-flags`). */
  effective(actor: StaffActor): Promise<EffectiveFlag[]>;
  list(actor: StaffActor): Promise<FeatureFlagView[]>;
  update(
    actor: StaffActor,
    key: FeatureFlagKey,
    input: UpdateFeatureFlag,
    headers: Headers,
  ): Promise<Result<FeatureFlagView, UseCaseError>>;
}

/**
 * The settings module's use cases (EPIC-01): today the feature flags. Each
 * group is optional; its routes answer `unavailable` without it.
 */
export interface SettingsModuleDeps {
  featureFlags?: FeatureFlagDeps;
}
