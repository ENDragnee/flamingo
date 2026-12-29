import type { Guard } from "@waldo/authz";
import type { PermissionKey, StaffActor } from "@waldo/capabilities";
import type { ErrorCode, FeatureFlagKey, FieldError, RealtimeTopic } from "@waldo/contracts";
import type { TokenIssuer } from "@waldo/realtime";
import { systemClock, type Clock, type Result } from "@waldo/shared";
import type { IdempotencyStore } from "./middleware/idempotency";
import type { BillingModuleDeps } from "./modules/billing/deps";
import type { CallsModuleDeps } from "./modules/calls/deps";
import type { InnModuleDeps } from "./modules/inn/deps";
import type { LoungeModuleDeps } from "./modules/lounge/deps";
import type { MenuModuleDeps } from "./modules/menu/deps";
import type { NotificationsModuleDeps } from "./modules/notifications/deps";
import type { ReportingModuleDeps } from "./modules/reporting/deps";
import type { RequestsModuleDeps } from "./modules/requests/deps";
import type { ServiceModuleDeps } from "./modules/service/deps";
import type { SettingsModuleDeps } from "./modules/settings/deps";
import type { StaffModuleDeps } from "./modules/staff/deps";
import type { StockModuleDeps } from "./modules/stock/deps";
import type { VenueModuleDeps } from "./modules/venue/deps";

/** An expected failure from a use case, as the API reports it. */
export interface UseCaseError {
  code: ErrorCode;
  message: string;
  fields?: FieldError[];
  /** Sent as the error's `details`, next to `fields`. */
  details?: Readonly<Record<string, unknown>>;
}

/**
 * Each module's use cases, typed by that module's `deps.ts` (EPIC-11/D4).
 * A module the app leaves out answers `unavailable`. The order is the order
 * `app.ts` mounts them in, which is the OpenAPI document's.
 */
export interface ApiModules {
  /** Feature flags (`modules/settings`). */
  settings?: SettingsModuleDeps;
  /** Staff accounts and roles (`modules/staff`). */
  staff?: StaffModuleDeps;
  /** The menu catalog (`modules/menu`). */
  menu?: MenuModuleDeps;
  /** Sections, tables and waiter assignment (`modules/venue`). */
  venue?: VenueModuleDeps;
  /** Table service: the business day, bills, rounds, tickets and the floor (`modules/service`). */
  service?: ServiceModuleDeps;
  /** Bill payment: payments, splits, adjustments, void, charges and the day close (`modules/billing`). */
  billing?: BillingModuleDeps;
  /** The caller's own inbox (`modules/notifications`). */
  notifications?: NotificationsModuleDeps;
  /** Guest calls, staff side and the public call (`modules/calls`). */
  calls?: CallsModuleDeps;
  /** Lounge reservations, one group per feature (`modules/lounge`, EPIC-05/D1). */
  lounge?: LoungeModuleDeps;
  /** Inn stays, one group per feature (`modules/inn`, EPIC-06/D1). */
  inn?: InnModuleDeps;
  /** Reports and the audit log viewer, one group per feature (`modules/reporting`, EPIC-07/D1). */
  reporting?: ReportingModuleDeps;
  /** Website requests, one group per feature (`modules/requests`, EPIC-08/D1). */
  requests?: RequestsModuleDeps;
  /** Bar and kitchen stock, one group per lane (`modules/stock`, EPIC-09/D1). */
  stock?: StockModuleDeps;
}

/**
 * What the API needs from the outside world. The app builds it once from
 * its settings; tests pass fakes. The platform's own dependencies sit at the
 * top level; the use cases are under `modules`.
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
  /**
   * Stored answers for routes that use `idempotent()` (EPIC-03/D9,
   * DEC-0036). Without it, those routes ignore `Idempotency-Key`.
   */
  idempotency?: IdempotencyStore;
  /** The modules' use cases (EPIC-11/D4). */
  modules?: ApiModules;
  /**
   * Live updates (FEATURE-0106): issues the browser's listen-only tokens.
   * Without it, `/api/realtime/token` answers `unavailable`.
   */
  realtime?: {
    tokens: TokenIssuer<RealtimeTopic>;
    /**
     * The event stream for a signed token, when the transport is Server-Sent
     * Events; without it `/api/realtime/stream` answers `unavailable`.
     */
    stream?: (token: string | null, signal: AbortSignal) => Promise<Response>;
  };
  /**
   * Provider webhooks (`POST /api/webhooks/payments/{provider}`, EPIC-04/D8):
   * public, authenticated by the provider's signature. `headers` are
   * lowercase; `rawBody` is the body exactly as sent, which the signature
   * covers. Without it, the route answers `unavailable`.
   */
  webhooks?: {
    payments(
      provider: "chapa" | "yagoutpay" | "simulated",
      raw: { headers: Readonly<Record<string, string>>; rawBody: Uint8Array },
    ): Promise<Result<Record<string, unknown>, UseCaseError>>;
  };
  /**
   * Counts one request of `subject` (an IP address) against the app's
   * budget for `bucket`, such as `guest-call`. The app sets each bucket's
   * window and limit. Routes that need it answer `unavailable` without it.
   */
  rateLimit?: (bucket: string, subject: string) => Promise<RateLimitVerdict>;
  /**
   * A feature flag for a guest, who has no user and no role (EPIC-08/D7):
   * the flag's own on/off and default, as no target matches. The public
   * request routes check `requests`, `inn` and `lounge` with it before the
   * body is read. Routes that need it answer `unavailable` without it.
   */
  guestFlag?: (key: FeatureFlagKey) => Promise<boolean>;
  /**
   * Scheduled jobs (ARCH-006 §6), run by `/api/cron/{job}` for a caller with
   * `Authorization: Bearer <secret>`. Each job is idempotent and returns what
   * it did. Without a secret, every job answers `unavailable`.
   */
  cron?: {
    secret: string | undefined;
    jobs: Readonly<Record<string, () => Promise<Record<string, unknown>>>>;
  };
}

/** What `ApiDeps.rateLimit` decided for one request. */
export interface RateLimitVerdict {
  allowed: boolean;
  /** When the caller may try again, in milliseconds. */
  resetAfterMs: number;
}

export const defaultDeps: ApiDeps = { clock: systemClock };
