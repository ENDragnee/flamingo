import type { StaffActor } from "@waldo/capabilities";
import type {
  FeatureFlagKey,
  FeatureFlagView,
  SiteSettingsView,
  UpdateFeatureFlag,
  UpdateSiteSettings,
} from "@waldo/contracts";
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
 * The public site's facts and the per-phone limit (FEATURE-0805;
 * EPIC-08/D17), on `settings.site.manage`. Changing a signature here is a
 * shared edit: tell the coordinator.
 */
export interface SiteSettingsDeps {
  get(actor: StaffActor, headers: Headers): Promise<Result<SiteSettingsView, UseCaseError>>;
  /**
   * Version-checked on `VenueSettings` (DEC-0020); writes
   * `settings.site-changed` and clears `{ kind: "site" }` after commit.
   */
  update(
    actor: StaffActor,
    input: UpdateSiteSettings,
    headers: Headers,
  ): Promise<Result<SiteSettingsView, UseCaseError>>;
}

/**
 * The settings module's use cases (EPIC-01): the feature flags and the
 * site settings (FEATURE-0805). Each group is optional; its routes answer
 * `unavailable` without it.
 */
export interface SettingsModuleDeps {
  featureFlags?: FeatureFlagDeps;
  site?: SiteSettingsDeps;
}
