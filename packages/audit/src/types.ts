import type {
  AuditActorType,
  AuditCategory,
  AuditDelivery,
  AuditOutcome,
  AuditSeverity,
} from "./vocabulary";

/** A JSON value, the only thing `before`, `after` and `metadata` may hold. */
export type AuditJson =
  | string
  | number
  | boolean
  | null
  | AuditJson[]
  | { [key: string]: AuditJson };

export interface AuditActor {
  /** Null when nobody is signed in, for example a failed sign-in. */
  id?: string | null;
  /** What to show for the actor: a name, or the email typed at a failed sign-in. */
  label?: string | null;
  type?: AuditActorType;
}

/** The request the event came from. Every field is optional. */
export interface AuditRequest {
  requestId?: string | null;
  sessionId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  method?: string | null;
  path?: string | null;
}

export interface AuditTarget<Entity extends string = string> {
  type: Entity;
  id?: string | null;
  label?: string | null;
}

/** What a caller says happened. `Action` and `Entity` are the app's vocabulary. */
export interface AuditEventInput<Action extends string = string, Entity extends string = string> {
  action: Action;
  target: AuditTarget<Entity>;
  actor?: AuditActor;
  category?: AuditCategory;
  outcome?: AuditOutcome;
  severity?: AuditSeverity;
  /** Why: required by the app for some actions (a void, a discount, a manual payment). */
  reason?: string | null;
  before?: AuditJson | null;
  after?: AuditJson | null;
  metadata?: AuditJson | null;
  request?: AuditRequest;
  delivery?: AuditDelivery;
  occurredAt?: Date;
}

/** A complete, redacted event, as a sink receives it. */
export interface AuditEvent<Action extends string = string, Entity extends string = string> {
  action: Action;
  target: { type: Entity; id: string | null; label: string | null };
  actor: { id: string | null; label: string | null; type: AuditActorType };
  category: AuditCategory;
  outcome: AuditOutcome;
  severity: AuditSeverity;
  reason: string | null;
  before: AuditJson | null;
  after: AuditJson | null;
  /** Top-level fields that differ between `before` and `after`. */
  changedFields: string[];
  metadata: AuditJson | null;
  request: Required<{ [K in keyof AuditRequest]: string | null }>;
  delivery: AuditDelivery;
  occurredAt: Date;
}

/** Writes events with no transaction to join: immediate and buffered ones. */
export interface AuditSink<Action extends string = string, Entity extends string = string> {
  record(event: AuditEvent<Action, Entity>): Promise<void>;
  /** Optional batch write; the buffer uses it when present. */
  recordMany?(events: readonly AuditEvent<Action, Entity>[]): Promise<void>;
}

/** Writes an event inside the caller's transaction, `Tx` being the app's transaction client. */
export interface TransactionalAuditSink<
  Tx,
  Action extends string = string,
  Entity extends string = string,
> {
  record(tx: Tx, event: AuditEvent<Action, Entity>): Promise<void>;
}
