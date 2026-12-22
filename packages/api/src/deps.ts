import type { Guard } from "@waldo/authz";
import type { PermissionKey, StaffActor } from "@waldo/capabilities";
import type {
  ErrorCode,
  FeatureFlagKey,
  FeatureFlagView,
  FieldError,
  UpdateFeatureFlag,
} from "@waldo/contracts";
import type { EffectiveFlag } from "@waldo/feature-flags";
import { systemClock, type Clock, type Result } from "@waldo/shared";

/** An expected failure from a use case, as the API reports it. */
export interface UseCaseError {
  code: ErrorCode;
  message: string;
  fields?: FieldError[];
}

/**
 * What the API needs from the outside world. The app builds it once from
 * its settings; tests pass fakes. Later epics add the database, Redis,
 * realtime and payments here.
 */
export interface ApiDeps {
  clock: Clock;
  /**
   * Answers every `/api/auth/*` request: sign-in, sign-out, sessions and
   * changing one's own password. The app passes its Better Auth
   * `auth.handler`. Without it, those paths answer `not_found`.
   */
  authHandler?: (request: Request) => Promise<Response>;
  /** Authenticates and authorizes `/api/v1` requests (`@waldo/authz`). */
  guard?: Guard<StaffActor, PermissionKey>;
  featureFlags?: {
    /** Every declared flag, evaluated for one person (`@waldo/feature-flags`). */
    effective(actor: StaffActor): Promise<EffectiveFlag[]>;
    list(actor: StaffActor): Promise<FeatureFlagView[]>;
    update(
      actor: StaffActor,
      key: FeatureFlagKey,
      input: UpdateFeatureFlag,
      headers: Headers,
    ): Promise<Result<FeatureFlagView, UseCaseError>>;
  };
}

export const defaultDeps: ApiDeps = { clock: systemClock };
