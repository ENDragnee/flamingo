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

/**
 * Everything a use case may touch (ARCH-003). The app builds one per request;
 * nothing here reads globals or settings. Later epics add the clock and
 * payments.
 */
export interface Ctx {
  actor: StaffActor & { name: string };
  db: Db;
  access: Access<StaffActor, PermissionKey>;
  audit: Pick<AuditService<Tx, AuditAction, AuditEntityType>, "inTransaction">;
  /**
   * Live-update signals (DEC-0019). A use case adds one only after its
   * transaction has committed; the app sends them after the response.
   */
  events: EventCollector<RealtimeTopic, RealtimeEvent>;
  /** Where the request came from, for the audit entry. */
  request: AuditRequest;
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
