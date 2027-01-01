import {
  ApiError,
  type BookingListEntry,
  type BookingRequest,
  type RequestKind,
  type Reservation,
} from "@waldo/api-client";
import { declineRequestSchema, normalisePhone } from "@waldo/contracts";
import { refusalOf, refusalReason, type Refusal } from "@/shared/api-refusal";
import { placeText, stayText } from "@/shared/inn-words";
import { partyText } from "@/shared/reservation-words";
import type { VenueClock } from "@/shared/venue-clock";
import { askedText, decidedText } from "./requests";

/** What can be done with an open request (EPIC-08/D11 to D13). */
export type Step = "book" | "link" | "decline";

/** What the signed-in person may do (EPIC-08/D8). A module that is off takes its part away. */
export interface Allowed {
  /** Confirm a room request with a new booking. */
  book: boolean;
  linkBooking: boolean;
  /** Confirm a table request with a new reservation. */
  reserve: boolean;
  /** Read the tables, to choose where a reservation is for. */
  seesTables: boolean;
  linkReservation: boolean;
  decline: boolean;
}

type Asked = Pick<BookingRequest, "status" | "kind" | "lounge">;

/** A reservation needs a place: the section the guest chose, or one chosen from the tables. */
const hasPlace = ({ lounge }: Asked, { seesTables }: Allowed): boolean =>
  seesTables || Boolean(lounge?.section);

/** The steps to offer on a request. "book" is "Make reservation" for a table. */
export function stepsFor(request: Asked, may: Allowed): Step[] {
  if (request.status !== "open") return [];
  const room = request.kind === "room";
  return [
    ...((room ? may.book : may.reserve && hasPlace(request, may)) ? (["book"] as const) : []),
    ...((room ? may.linkBooking : may.linkReservation) ? (["link"] as const) : []),
    ...(may.decline ? (["decline"] as const) : []),
  ];
}

/**
 * What to say in the place of "Make reservation" to someone who may reserve
 * but has no way to say where; `null` for everyone else.
 */
export const noPlaceText = (request: Asked, may: Allowed): string | null =>
  request.status === "open" && request.kind === "lounge" && may.reserve && !hasPlace(request, may)
    ? "The guest chose no section, and you can't see the tables to choose one. Ask an admin to make the reservation, or link one already made."
    : null;

const MADE = { room: "booking", lounge: "reservation" } as const;
/** What a request of this kind becomes. */
export const madeOf = (kind: RequestKind) => MADE[kind];

export const stepLabel = (step: Step, kind: RequestKind): string =>
  ({
    book: `Make ${madeOf(kind)}`,
    link: `Link a ${madeOf(kind)} already made`,
    decline: "Decline",
  })[step];

/** "Abebe Kebede: Tue 12 Jan to Thu 14 Jan, 2 nights. Deluxe Double, 2 guests". */
export function requestText(request: BookingRequest): string {
  const { when, what } = askedText(request);
  return `${request.guestName}: ${when}. ${what}`;
}

// ── What became of it ──────────────────────────────────────────────────────

/** Said above the list once this person decided a request. */
export function doneText({
  guestName,
  status,
  booking,
  reservation,
}: Pick<BookingRequest, "guestName" | "status" | "booking" | "reservation">): string {
  const made = booking ?? reservation;
  return `${guestName}'s request is ${status}${made ? `: ${made.label}` : ""}.`;
}

/**
 * What an open sheet says once its request is decided, or `null` while it is
 * open. It may be this person's own: in another window, or when no answer came.
 */
export function overText(
  request: BookingRequest,
  staffId: string,
  clock: VenueClock,
): string | null {
  const how = decidedText(request, clock);
  if (!how) return null;
  const made = request.booking ?? request.reservation;
  const became = made ? ` It became the ${madeOf(request.kind)} ${made.label}.` : "";
  return request.decidedBy?.id === staffId
    ? `You have decided this request already. ${how}.${became}`
    : `This request was decided meanwhile. ${how}.${became} Nothing you entered here was saved.`;
}

/** The API refused because the request is decided (EPIC-08/D14). */
export const isDecided = (error: unknown): boolean => refusalReason(error) === "not_open";

export const DECIDED_MEANWHILE =
  "This request was decided meanwhile. Nothing you entered here was saved.";

// ── Refusals ──────────────────────────────────────────────────────────────

/** The API's own words, but for what this screen knows better. */
export function decisionRefusalOf(error: unknown, kind: RequestKind): Refusal {
  if (error instanceof ApiError && error.status === 403) {
    return {
      message:
        "You can't do this now. It is switched off, or your role doesn't include it. Ask admin.",
      fields: {},
    };
  }
  return refusalOf(error, {
    changedElsewhere: `The request${kind === "room" ? " or the room" : ""} was changed meanwhile, so nothing was saved. Look at it again, then try again.`,
    notFound: "This request no longer exists.",
  });
}

export const NO_ANSWER =
  "No answer came, so it may have gone through. Try again: nothing is done twice.";

/** The other request that a booking or reservation is linked to already (EPIC-08/D12). */
export function linkedRequestId(error: unknown): string | null {
  if (!(error instanceof ApiError) || refusalReason(error) !== "already_linked") return null;
  const { requestId } = error.details as { requestId?: unknown };
  return typeof requestId === "string" ? requestId : null;
}

/** Why a link was refused; `other` is the request of `linkedRequestId`, once it is read. */
export function linkRefusalText(
  error: unknown,
  kind: RequestKind,
  other: BookingRequest | undefined,
): string {
  const made = madeOf(kind);
  const { message, fields } = decisionRefusalOf(error, kind);
  if ("bookingId" in fields || "reservationId" in fields) {
    return `That ${made} no longer exists. Choose another one.`;
  }
  switch (refusalReason(error)) {
    case "not_live":
      return `That ${made} has ended, so it can't be linked. Choose another one.`;
    case "already_linked": {
      const whose = other ? `: ${other.guestName}, ${askedText(other).when}` : "";
      return `That ${made} is already linked to another request${whose}. Choose another one.`;
    }
    default:
      return message;
  }
}

// ── What to link (EPIC-08/D12) ────────────────────────────────────────────

/** A booking or reservation to choose from. */
export interface LinkOption {
  id: string;
  guestName: string;
  phone: string | null;
  when: string;
  what: string;
  /** What makes it stand out: "In house", "Same phone". */
  marks: string[];
}

/**
 * The phone to look for: an Ethiopian number as "0911234567", because the inn
 * keeps a phone as it was typed and finds both ways of writing it by this one.
 */
export const phoneToFind = (phone: string): string => phone.replace(/^\+251/, "0");

const samePhone = (a: string | null | undefined, b: string): boolean =>
  a !== null && a !== undefined && (normalisePhone(a) ?? a) === (normalisePhone(b) ?? b);

const PHONE_MARK = "Same phone";

export const bookingOption = (
  booking: BookingListEntry,
  request: Pick<BookingRequest, "phone">,
): LinkOption => ({
  id: booking.id,
  guestName: booking.guestName,
  phone: booking.phone,
  when: stayText(booking),
  what: `${placeText(booking)}, ${partyText(booking.guests)}`,
  marks: [
    ...(samePhone(booking.phone, request.phone) ? [PHONE_MARK] : []),
    ...(booking.status === "checked_in" ? ["In house"] : []),
  ],
});

/**
 * The reservations that may be linked: still booked or seated. Those with the
 * request's phone come first, then those of the day it asks for; the API's
 * order holds among them. The phone is missing for whoever may not see it.
 */
export function reservationOptions(
  reservations: readonly Reservation[],
  request: Pick<BookingRequest, "phone" | "lounge">,
  clock: VenueClock,
): LinkOption[] {
  const day = request.lounge && clock.date(request.lounge.startsAt);
  const rank = ({ phone, startsAt }: Reservation) =>
    samePhone(phone, request.phone) ? 0 : clock.date(startsAt) === day ? 1 : 2;
  return reservations
    .filter(({ status }) => status === "booked" || status === "seated")
    .sort((a, b) => rank(a) - rank(b))
    .map((one) => ({
      id: one.id,
      guestName: one.guestName,
      phone: one.phone ?? null,
      when: `${clock.date(one.startsAt)}, ${clock.time(one.startsAt)}`,
      what: `${one.table ? `${one.table.label}, ${one.section.name}` : `Any table in ${one.section.name}`}, ${partyText(one.partySize)}`,
      marks: [
        ...(samePhone(one.phone, request.phone) ? [PHONE_MARK] : []),
        ...(one.status === "seated" ? ["Seated"] : []),
      ],
    }));
}

// ── Declining (EPIC-08/D13) ───────────────────────────────────────────────

const OTHER = "other";
const REASONS = [
  { value: "no_room", label: "No room free on those dates", kind: "room" },
  { value: "lounge_full", label: "The lounge is full at that time", kind: "lounge" },
  { value: "not_reached", label: "We could not reach the guest", kind: null },
  { value: "date_passed", label: "The date has passed", kind: null },
  { value: OTHER, label: "Other", kind: null },
] as const;
export type DeclineChoice = (typeof REASONS)[number]["value"];

/** D13's reasons, without the one that belongs to the other kind. */
export const declineReasons = (kind: RequestKind) =>
  REASONS.filter((reason) => reason.kind === null || reason.kind === kind);

/** The reason to send, or what is missing: the contract's own words, on the choice or on the text. */
export function readReason(
  choice: DeclineChoice | null,
  text: string,
): { reason: string; problem?: never } | { reason?: never; problem: string } {
  const said =
    choice === OTHER ? text : (REASONS.find(({ value }) => value === choice)?.label ?? "");
  const read = declineRequestSchema.shape.reason.safeParse(said);
  return read.success ? { reason: read.data } : { problem: read.error.issues[0]!.message };
}
