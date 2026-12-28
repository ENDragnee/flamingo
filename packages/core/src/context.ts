import type { AuditRequest, AuditService } from "@waldo/audit";
import type { Access } from "@waldo/authz";
import type { PermissionKey, StaffActor } from "@waldo/capabilities";
import type {
  AuditAction,
  AuditEntityType,
  ErrorCode,
  FieldError,
  RealtimeEvent,
  RealtimeTopic,
} from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import type { EventCollector } from "@waldo/realtime";
import type { Clock } from "@waldo/shared";

/**
 * Everything a use case may touch (ARCH-003). The app builds one per request;
 * nothing here reads globals or settings. Later epics add payments.
 */
export interface Ctx {
  actor: StaffActor & { name: string };
  db: Db;
  /**
   * "Now" for the use case: write `ctx.clock.now()`, never `new Date()`, so a
   * test can fix it (a late ticket, a long-running tab). Rules the database
   * checks with its own `now()` stay on the database's clock.
   */
  clock: Clock;
  access: Access<StaffActor, PermissionKey>;
  audit: Pick<AuditService<Tx, AuditAction, AuditEntityType>, "inTransaction">;
  /**
   * Live-update signals (DEC-0019). A use case adds them inside the
   * transaction of the write they announce, on its success path: the app
   * saves them with the write (its outbox) and sends them once it commits,
   * so a rollback or a refusal sends nothing.
   */
  events: EventCollector<RealtimeTopic, RealtimeEvent>;
  /**
   * Clears the app's cached copies of what a write changed (ARCH-006 §4). A
   * use case awaits it after its transaction has committed and before it
   * answers, so the next request reads the change.
   */
  cache: CacheInvalidation;
  /** Where the request came from, for the audit entry. */
  request: AuditRequest;
}

/**
 * Data the app may cache, named by what a write changed. Add a kind when a
 * new cache needs clearing; the app's `invalidate` must handle every kind.
 */
export type CachedData =
  /** A role and its grants. */
  | { kind: "role"; key: string }
  /** What is cached for one account, such as the flags on for them. */
  | { kind: "account"; id: string }
  /** Anything that depends on feature flags. */
  | { kind: "feature-flags" }
  /** One person's inbox: their undismissed notifications. */
  | { kind: "inbox"; userId: string }
  /** The orderable menu: any category, item or serve. */
  | { kind: "menu" }
  /** The public site's facts (EPIC-08/D18): cleared after `PATCH /settings/site` commits. */
  | { kind: "site" };

/**
 * The port use cases clear caches through, so `@waldo/core` never imports
 * Redis (DEC-0024). The app implements it on its Redis client.
 */
export interface CacheInvalidation {
  /** Clears every cached copy of `data`. Resolves once done; never rejects. */
  invalidate(...data: CachedData[]): Promise<void>;
}

/** An expected failure, returned rather than thrown. Codes are the API's (ARCH-004). */
export interface DomainError {
  code: ErrorCode;
  message: string;
  /** For `validation`: which inputs are wrong. */
  fields?: FieldError[];
  /** What the screen may offer instead, sent as the error's `details` (`{ offer: "hide" }`). */
  details?: Readonly<Record<string, unknown>>;
}
