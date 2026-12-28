import type { AuditJson } from "@waldo/audit";
import {
  REQUEST_MESSAGES,
  type AuditAction,
  type RequestConflictReason,
  type RequestStatus,
} from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import type { Ctx, DomainError } from "../../context";
import { notifier, type Notifier } from "../../staff";
import { requestHref, requestNoticeTitle, type NoticeFacts } from "../domain/notice";
import { holdersOf, requestSettings, type RequestSettingsRow } from "../repositories/shared";

/**
 * What every requests use case shares (EPIC-08/D8, D14 to D16). Each
 * feature's use cases are in a file of their own beside this one.
 */

// ── Permissions (D8) ──────────────────────────────────────────────────────
// Each staff use case checks its own with `ctx.access.assert` before it
// reads, as the route already did (DEC-0017). The `requests` flag refuses
// the first two with `module-off`; the `inn` and `lounge` flags the others.

/** The queue and one request (D9), and the `requests` topic (D15). */
export const VIEW_REQUESTS = "requests.request.view";
/** Confirm, link and decline (D11 to D13), and the new-request notice (D15). */
export const HANDLE_REQUESTS = "requests.request.handle";
/** Confirming a room request also needs the inn's own permission (D8). */
export const MANAGE_BOOKINGS = "inn.booking.manage";
/** Confirming a lounge request also needs the lounge's own permission (D8). */
export const BOOK_RESERVATIONS = "lounge.reservation.book";

// ── Contexts ──────────────────────────────────────────────────────────────

/**
 * What a guest's request (signed out, `/api/public`) may touch: no actor
 * and no access check, as the guest call (EPIC-03/D7). The submits write
 * the request, its signal and its notices; nothing is audited (D16).
 */
export type RequestGuestCtx = Pick<Ctx, "db" | "clock" | "events" | "cache">;

// ── Refusals (D14) ────────────────────────────────────────────────────────

/** A `validation` refusal on one field. */
export function fieldRefusal(field: string, message: string): DomainError {
  return { code: "validation", message, fields: [{ field, messages: [message] }] };
}

/** A cursor this view did not give (D9). */
export const BAD_CURSOR: DomainError = fieldRefusal("cursor", REQUEST_MESSAGES.badCursor);
/** An unknown request id (D9). */
export const REQUEST_NOT_FOUND: DomainError = {
  code: "not_found",
  message: REQUEST_MESSAGES.notFound,
};

/** A `conflict` with `details.reason` and anything else the screen shows (D14). */
export function requestConflict(
  reason: RequestConflictReason,
  message: string,
  details: Readonly<Record<string, unknown>> = {},
): DomainError {
  return { code: "conflict", message, details: { reason, ...details } };
}

/** The request is already confirmed or declined (D2): `details.status` says which. */
export function notOpen(status: Exclude<RequestStatus, "open">): DomainError {
  return requestConflict("not_open", REQUEST_MESSAGES.notOpen, { status });
}

/** A room request sent to `/reservation`, or the other way round (D11). */
export const WRONG_KIND: DomainError = requestConflict("wrong_kind", REQUEST_MESSAGES.wrongKind);

/** The booking or reservation to link does not exist (D12): `validation` on its field. */
export function noSuchLink(kind: "room" | "lounge"): DomainError {
  return kind === "room"
    ? fieldRefusal("bookingId", REQUEST_MESSAGES.noSuchBooking)
    : fieldRefusal("reservationId", REQUEST_MESSAGES.noSuchReservation);
}

/** The booking or reservation to link has ended (D12). */
export function notLive(kind: "room" | "lounge"): DomainError {
  return requestConflict(
    "not_live",
    kind === "room" ? REQUEST_MESSAGES.bookingNotLive : REQUEST_MESSAGES.reservationNotLive,
  );
}

/** The booking or reservation to link is on another request (D12). */
export function alreadyLinked(requestId: string): DomainError {
  return requestConflict("already_linked", REQUEST_MESSAGES.alreadyLinked, { requestId });
}

// ── Settings ──────────────────────────────────────────────────────────────

/** The venue's time zone, per-phone limit, site phone and default reservation length. */
export function settingsOf(db: Db | Tx): Promise<RequestSettingsRow> {
  return requestSettings(db);
}

/** The phone the guest's messages name, or `null` while unset (D5, D7, D17). */
export async function sitePhone(ctx: Pick<Ctx, "db">): Promise<string | null> {
  return (await requestSettings(ctx.db)).sitePhone;
}

// ── Signals (D15) ─────────────────────────────────────────────────────────
// Added inside the write's transaction on its success path, so a rollback
// sends nothing.

/** `request.changed` on `requests`, whatever `inn` and `lounge` say. */
export function requestChanged(ctx: Pick<Ctx, "events">, id: string): void {
  ctx.events.add("requests", { type: "request.changed", id });
}

// ── Notices (D15) ─────────────────────────────────────────────────────────

/** What the request's notices are about, so deciding it dismisses them for everyone. */
const ENTITY_TYPE = "booking-request";

/** The notices of one request, as `Notifier.dismiss` matches them. */
export function requestNotices(id: string) {
  return { kind: "booking_request", entityType: ENTITY_TYPE, entityId: id } as const;
}

/**
 * Writes the `booking_request` notice, in the request's transaction, to
 * every active account holding `requests.request.handle`, admin included
 * (`holdersOf`): "Room request: Abebe Kebede, 12–14 Jan, 2 guests", linking
 * to `/requests/{id}`. A guest has no actor, so it needs only the guest
 * context. Await `notices.cleared()` once the transaction has committed.
 */
export async function notifyNewRequest(
  notices: Notifier,
  tx: Tx,
  request: NoticeFacts & { id: string },
  timeZone: string,
): Promise<number> {
  const title = requestNoticeTitle(request, timeZone);
  const holders = await holdersOf(tx, HANDLE_REQUESTS);
  for (const holder of holders) {
    await notices.notify(tx, {
      recipientId: holder.id,
      title,
      href: requestHref(request.id),
      ...requestNotices(request.id),
    });
  }
  return holders.length;
}

/**
 * Dismisses every notice of the request, for every recipient, once it is
 * decided (spec "Request decided elsewhere"), inside the decision's
 * transaction. Await `notices.cleared()` once it has committed.
 */
export function dismissRequestNotices(notices: Notifier, tx: Tx, id: string): Promise<number> {
  return notices.dismiss(tx, requestNotices(id));
}

/** The notifier a requests use case writes and dismisses its notices through. */
export function requestNotifier(ctx: Pick<Ctx, "clock" | "events" | "cache">): Notifier {
  return notifier(ctx);
}

// ── Audit (D16) ───────────────────────────────────────────────────────────
// Transactional entries (ARCH-006 §7), entity type `booking-request`. The
// guest's phone stays in the request row and is not copied into the entry.
// A received request is not audited.

/** A request's entry, labelled with the guest's name, as the audit screen lists it. */
export function recordRequest(
  ctx: Ctx,
  tx: Tx,
  action: Extract<AuditAction, `booking-request.${string}`>,
  request: { id: string; guestName: string },
  before: AuditJson | null,
  after: AuditJson | null,
): Promise<void> {
  return ctx.audit.inTransaction(tx, {
    action,
    target: { type: "booking-request", id: request.id, label: request.guestName },
    actor: { id: ctx.actor.id, label: ctx.actor.name },
    before,
    after,
    request: ctx.request,
  });
}
