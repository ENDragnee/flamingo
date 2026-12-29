import type {
  BookingStatus,
  ConfirmLoungeRequest,
  ConfirmRoomRequest,
  RequestKind,
  RequestView,
  ReservationStatus,
} from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { bookingRaceRefusal, createBookingIn, isLiveBooking } from "../../inn";
import { createReservationIn, isLive, reservationRaceRefusal } from "../../lounge";
import type { Notifier } from "../../staff";
import { RECORD_CHANGED, withTx } from "../../transaction";
import { toRequestView } from "../domain/view";
import {
  isLinkTaken,
  lockBookingToLink,
  lockReservationToLink,
  requestLinkedTo,
  type LinkTarget,
} from "../repositories/confirm";
import {
  decide,
  lockRequest,
  requestViewRow,
  type Decision,
  type RequestRow,
} from "../repositories/shared";
import {
  alreadyLinked,
  BOOK_RESERVATIONS,
  dismissRequestNotices,
  HANDLE_REQUESTS,
  MANAGE_BOOKINGS,
  noSuchLink,
  notLive,
  notOpen,
  recordRequest,
  REQUEST_NOT_FOUND,
  requestChanged,
  requestNotifier,
  settingsOf,
  WRONG_KIND,
} from "./shared";

/**
 * Confirm a request (FEATURE-0804; EPIC-08/D11, D12): by saving its booking
 * or reservation through the inn's or lounge's own create body, or by
 * linking one front desk made by hand. Everything runs in one transaction,
 * in this order: lock the request; refuse one that is not open, has changed
 * or is of the other kind; create the booking or reservation, or check the
 * one to link; then `open → confirmed`, the `booking-request.confirmed`
 * entry, `request.changed` and the dismissal of the request's notices. A
 * refusal anywhere leaves the request open and writes nothing.
 */

/** `open → confirmed` could not be written although the request was locked open: roll back. */
class DecisionLost extends Error {
  constructor() {
    super("The request changed under its own lock");
  }
}

/** What confirming saved or linked, for the decision and the audit entry (D16). */
type Confirmation =
  | { how: "created" | "linked"; decision: { status: "confirmed"; bookingId: string } }
  | { how: "created" | "linked"; decision: { status: "confirmed"; reservationId: string } };

/**
 * `POST /requests/{id}/booking` (D11, D12): a room request confirmed by
 * `inn.createBookingIn` with `booking`, or linked to the booking `bookingId`.
 * Needs `requests.request.handle` and `inn.booking.manage`. The inn's own
 * refusals pass through unchanged; a lost race on the room is `room_booked`.
 */
export async function confirmRoomRequest(
  ctx: Ctx,
  id: string,
  input: ConfirmRoomRequest,
): Promise<Result<RequestView, DomainError>> {
  ctx.access.assert(ctx.actor, HANDLE_REQUESTS);
  ctx.access.assert(ctx.actor, MANAGE_BOOKINGS);
  return confirmRequest(ctx, id, input.version, "room", {
    async confirm(tx) {
      if (input.booking) {
        const created = await createBookingIn(ctx, tx, input.booking);
        if (!created.ok) return created;
        return ok({
          how: "created",
          decision: { status: "confirmed", bookingId: created.value.id },
        });
      }
      const bookingId = input.bookingId!;
      const refused = await linkRefusal(tx, "room", await lockBookingToLink(tx, bookingId), {
        bookingId,
      });
      if (refused) return err(refused);
      return ok({ how: "linked", decision: { status: "confirmed", bookingId } });
    },
    raceRefusal: (error) =>
      input.booking
        ? bookingRaceRefusal(ctx, error, input.booking)
        : linkRaceRefusal(ctx, error, { bookingId: input.bookingId! }),
  });
}

/**
 * `POST /requests/{id}/reservation` (D11, D12): a lounge request confirmed
 * by `lounge.createReservationIn` with `reservation` (its warnings resent
 * with `confirmOverCapacity` or `confirmSectionFull`), or linked to the
 * reservation `reservationId`. Needs `requests.request.handle` and
 * `lounge.reservation.book`. A lost race on the table is `overlap`.
 */
export async function confirmLoungeRequest(
  ctx: Ctx,
  id: string,
  input: ConfirmLoungeRequest,
): Promise<Result<RequestView, DomainError>> {
  ctx.access.assert(ctx.actor, HANDLE_REQUESTS);
  ctx.access.assert(ctx.actor, BOOK_RESERVATIONS);
  return confirmRequest(ctx, id, input.version, "lounge", {
    async confirm(tx) {
      if (input.reservation) {
        const created = await createReservationIn(ctx, tx, input.reservation);
        if (!created.ok) return created;
        return ok({
          how: "created",
          decision: { status: "confirmed", reservationId: created.value.id },
        });
      }
      const reservationId = input.reservationId!;
      const refused = await linkRefusal(
        tx,
        "lounge",
        await lockReservationToLink(tx, reservationId),
        { reservationId },
      );
      if (refused) return err(refused);
      return ok({ how: "linked", decision: { status: "confirmed", reservationId } });
    },
    raceRefusal: (error) =>
      input.reservation
        ? reservationRaceRefusal(ctx, error, input.reservation)
        : linkRaceRefusal(ctx, error, { reservationId: input.reservationId! }),
  });
}

/** The part of confirming that differs between the two kinds and the two ways. */
interface ConfirmStep {
  /** Saves the booking or reservation, or checks the one to link, inside the request's transaction. */
  confirm(tx: Tx): Promise<Result<Confirmation, DomainError>>;
  /** The answer to an error that aborted the transaction, or `null` to throw it again. */
  raceRefusal(error: unknown): Promise<DomainError | null>;
}

async function confirmRequest(
  ctx: Ctx,
  id: string,
  version: number,
  kind: RequestKind,
  step: ConfirmStep,
): Promise<Result<RequestView, DomainError>> {
  if (!isUuid(id)) return err(REQUEST_NOT_FOUND);
  const notices = requestNotifier(ctx);
  let result: Result<RequestView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<RequestView, DomainError>> => {
      const request = await lockRequest(tx, id);
      if (!request) return err(REQUEST_NOT_FOUND);
      const refused = openRefusal(request, version, kind);
      if (refused) return err(refused);

      const confirmed = await step.confirm(tx);
      if (!confirmed.ok) return confirmed;
      return finish(ctx, tx, notices, request, confirmed.value);
    });
  } catch (error) {
    if (error instanceof DecisionLost) return err(RECORD_CHANGED);
    const lost = await step.raceRefusal(error);
    if (lost) return err(lost);
    throw error;
  }
  if (result.ok) await notices.cleared();
  return result;
}

/** D14's order: already decided, then changed since it was read, then the other kind. */
function openRefusal(request: RequestRow, version: number, kind: RequestKind): DomainError | null {
  if (request.status !== "open") return notOpen(request.status);
  if (request.version !== version) return RECORD_CHANGED;
  if (request.kind !== kind) return WRONG_KIND;
  return null;
}

/**
 * D12's checks on the booking or reservation to link, read `FOR SHARE`:
 * none is `validation` on its field, one that has ended is `not_live`, and
 * one on another request is `already_linked` with that request's id.
 */
async function linkRefusal(
  tx: Tx,
  kind: RequestKind,
  target: LinkTarget | null,
  link: { bookingId: string } | { reservationId: string },
): Promise<DomainError | null> {
  if (!target) return noSuchLink(kind);
  const live =
    kind === "room"
      ? isLiveBooking(target.status as BookingStatus)
      : isLive(target.status as ReservationStatus);
  if (!live) return notLive(kind);
  const other = await requestLinkedTo(tx, link);
  return other ? alreadyLinked(other.id) : null;
}

/**
 * Two requests linked to one booking or reservation at the same moment:
 * the unique link kept the other one, so name it, now committed.
 */
async function linkRaceRefusal(
  ctx: Pick<Ctx, "db">,
  error: unknown,
  link: { bookingId: string } | { reservationId: string },
): Promise<DomainError | null> {
  if (!isLinkTaken(error)) return null;
  const other = await requestLinkedTo(ctx.db, link);
  return other ? alreadyLinked(other.id) : null;
}

/** `open → confirmed`, the entry, the signal and the dismissal (D11, D15, D16). */
async function finish(
  ctx: Ctx,
  tx: Tx,
  notices: Notifier,
  request: RequestRow,
  { how, decision }: Confirmation,
): Promise<Result<RequestView, DomainError>> {
  const at = ctx.clock.now();
  const decided = await decide(tx, request, decision satisfies Decision, {
    id: ctx.actor.id,
    at,
  });
  // The request is locked and was open at this version, so this cannot be
  // refused; were it, the booking just saved must not commit without it.
  if (!decided.ok) throw new DecisionLost();

  const link: Record<string, string> =
    "bookingId" in decision
      ? { bookingId: decision.bookingId }
      : { reservationId: decision.reservationId };
  await recordRequest(
    ctx,
    tx,
    "booking-request.confirmed",
    request,
    { status: request.status },
    { status: "confirmed", kind: request.kind, ...link, how },
  );
  requestChanged(ctx, request.id);
  await dismissRequestNotices(notices, tx, request.id);

  const { timezone } = await settingsOf(tx);
  const row = (await requestViewRow(tx, request.id))!;
  return ok(toRequestView(row, { now: at, timeZone: timezone, availability: null }));
}
