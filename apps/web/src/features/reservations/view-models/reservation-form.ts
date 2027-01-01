import type {
  CreateReservation,
  Reservation,
  ReservationPrefill,
  TableBoard,
  UpdateReservation,
} from "@waldo/api-client";
import {
  createReservationSchema,
  RESERVATION_MAX_MINUTES,
  RESERVATION_MIN_MINUTES,
  RESERVATION_MINUTES_STEP,
} from "@waldo/contracts";
import { refusalOf, refusalReason, type Refusal } from "@/shared/api-refusal";
import type { VenueClock } from "@/shared/venue-clock";

/** Messages by field, named as the server names them; the place's is `tableId` or `sectionId`. */
export type Problems = Readonly<Record<string, string>>;

/** Where a booking is for: one table, or any table in a section (EPIC-05/D3). */
export interface Place {
  kind: "table" | "section";
  id: string;
  /** Kept for when the list has it no more, or can't be read. */
  label: string;
}

/** The reservation as typed. */
export interface ReservationDraft {
  guestName: string;
  phone: string;
  partySize: string;
  /** The venue's date and start time: "2026-12-30", "20:00". */
  date: string;
  time: string;
  /** `null` for the venue's default length (EPIC-05/D4). */
  minutes: number | null;
  place: Place | null;
  note: string;
}

/** v4's start time, which most guests book for. */
const USUAL_START = "19:00";

/** Today at the venue, at v4's start time while that is still to come. */
export const newDraft = (now: Date, clock: VenueClock): ReservationDraft => {
  const moment = now.toISOString();
  return {
    guestName: "",
    phone: "",
    partySize: "2",
    date: clock.day(moment),
    time: clock.time(moment) < USUAL_START ? USUAL_START : "",
    minutes: null,
    place: null,
    note: "",
  };
};

const anyTableIn = (section: string): string => `Any table in ${section}`;

/** The draft a change starts from. The phone is there for whoever may see it (EPIC-05/D7). */
export const draftOf = (
  { guestName, phone, partySize, startsAt, minutes, place, section, table, note }: Reservation,
  clock: VenueClock,
): ReservationDraft => ({
  guestName,
  phone: phone ?? "",
  partySize: String(partySize),
  date: clock.day(startsAt),
  time: clock.time(startsAt),
  minutes,
  place:
    place === "table" && table
      ? { kind: "table", id: table.id, label: `${table.label}, ${section.name}` }
      : { kind: "section", id: section.id, label: anyTableIn(section.name) },
  note: note ?? "",
});

/** The draft a website request starts from (EPIC-08/D9), at any table of the section it names. */
export const requestDraft = (
  { guestName, phone, partySize, date, time, minutes, sectionId, note }: ReservationPrefill,
  sectionName: string | null,
): ReservationDraft => ({
  guestName,
  phone,
  partySize: String(partySize),
  date,
  time,
  minutes,
  place:
    sectionId && sectionName
      ? { kind: "section", id: sectionId, label: anyTableIn(sectionName) }
      : null,
  note: note ?? "",
});

/**
 * Whether the person may change this booking. A change sends the whole
 * booking, its phone included, and the API saves what it gets: without the
 * guest's phone (`lounge.reservation.contact`) it would be lost.
 */
export const canChange = ({ status, phone }: Pick<Reservation, "status" | "phone">): boolean =>
  status === "booked" && phone !== undefined;

// ── What can be chosen ────────────────────────────────────────────────────

/** A section with its tables, in the table board's order. */
export interface PlaceSection {
  id: string;
  name: string;
  tables: readonly { id: string; label: string; seats: number }[];
}

export const placesOf = ({ sections }: TableBoard): PlaceSection[] =>
  sections.map(({ id, name, tables }) => ({
    id,
    name,
    tables: tables.map((table) => ({ id: table.id, label: table.label, seats: table.seats })),
  }));

export interface PlaceGroup {
  name: string;
  /** `says` is the choice in the list: "V1, seats 6". */
  places: (Place & { says: string })[];
}

/** Each section's choices: any of its tables, then each one. */
export const placeGroups = (sections: readonly PlaceSection[]): PlaceGroup[] =>
  sections.map(({ id, name, tables }) => ({
    name,
    places: [
      { kind: "section", id, label: anyTableIn(name), says: anyTableIn(name) },
      ...tables.map((table) => ({
        kind: "table" as const,
        id: table.id,
        label: `${table.label}, ${name}`,
        says: `${table.label}, seats ${table.seats}`,
      })),
    ],
  }));

/** The lengths the API takes (EPIC-05/D3). */
export const LENGTHS: readonly number[] = Array.from(
  { length: (RESERVATION_MAX_MINUTES - RESERVATION_MIN_MINUTES) / RESERVATION_MINUTES_STEP + 1 },
  (_, step) => RESERVATION_MIN_MINUTES + step * RESERVATION_MINUTES_STEP,
);

/** "Until 00:00 the next day.", or nothing while the time or the length is not known. */
export function endText(time: string, minutes: number | null): string | null {
  const [hour, minute] = time.split(":").map(Number);
  if (hour === undefined || minute === undefined || minutes === null) return null;
  const end = hour * 60 + minute + minutes;
  const two = (value: number) => String(value).padStart(2, "0");
  const at = `${two(Math.floor(end / 60) % 24)}:${two(end % 60)}`;
  return `Until ${at}${end >= 24 * 60 ? " the next day" : ""}.`;
}

// ── What is sent ──────────────────────────────────────────────────────────

/** The reservation to send, or everything to fix first: the contract's own rules and words. */
export function readReservation(
  draft: ReservationDraft,
): { details: CreateReservation; problems?: never } | { details?: never; problems: Problems } {
  const { guestName, phone, partySize, date, time, minutes, place, note } = draft;
  const read = createReservationSchema.safeParse({
    guestName,
    phone,
    partySize: /^\s*\d+\s*$/.test(partySize) ? Number(partySize) : Number.NaN,
    date,
    time,
    ...(minutes !== null && { minutes }),
    ...(place && { [place.kind === "table" ? "tableId" : "sectionId"]: place.id }),
    ...(note.trim() && { note }),
  });
  if (read.success) {
    // The client's types refuse a key that is there but `undefined`.
    return { details: JSON.parse(JSON.stringify(read.data)) as CreateReservation };
  }
  const problems: Record<string, string> = {};
  for (const { path, message } of read.error.issues) problems[String(path[0])] ??= message;
  // The schema looks at the place only once every field is right by itself.
  if (!place) problems["tableId"] = "Choose a table or a section";
  return { problems };
}

/** The change to send: the whole booking, with the version it started from (EPIC-05/D7). */
export const changeOf = (
  details: CreateReservation,
  { minutes, version }: Pick<Reservation, "minutes" | "version">,
): UpdateReservation => ({ ...details, minutes: details.minutes ?? minutes, version });

/** Whether `details` say what is saved already. */
export function saysTheSame(
  details: CreateReservation,
  reservation: Reservation,
  clock: VenueClock,
): boolean {
  const saved = readReservation(draftOf(reservation, clock)).details;
  return JSON.stringify(saved) === JSON.stringify(details);
}

// ── What came back ────────────────────────────────────────────────────────

/** What staff have to confirm, in the API's own words (EPIC-05/D6). */
export interface Warning {
  message: string;
  confirm: Pick<CreateReservation, "confirmOverCapacity" | "confirmSectionFull">;
}

/** The warning in a refusal, or `null` for one that can't be confirmed away, as an overlap. */
export function warningIn(error: unknown, { message }: Refusal): Warning | null {
  switch (refusalReason(error)) {
    case "over_capacity":
      return { message, confirm: { confirmOverCapacity: true } };
    case "section_full":
      return { message, confirm: { confirmSectionFull: true } };
    default:
      return null;
  }
}

export const reservationRefusalOf = (error: unknown): Refusal =>
  refusalOf(error, {
    // It may have been this person's own, when no answer came the first time.
    changedElsewhere:
      "This reservation was changed meanwhile. This is how it is now: check it before you change it again.",
    notFound: "This reservation is no longer there.",
  });

/** "V1, Fri 1 Jan, 21:00 to 00:00 the next day". */
function bookedFor({ table, section, startsAt, endsAt }: Reservation, clock: VenueClock): string {
  const where = table?.label ?? `any table in ${section.name}`;
  const nextDay = clock.day(endsAt) === clock.day(startsAt) ? "" : " the next day";
  return `${where}, ${clock.date(startsAt)}, ${clock.time(startsAt)} to ${clock.time(endsAt)}${nextDay}`;
}

export const bookedText = (reservation: Reservation, clock: VenueClock): string =>
  `Booked ${reservation.guestName}: ${bookedFor(reservation, clock)}.`;

export const changedText = (reservation: Reservation, clock: VenueClock): string =>
  `Changed ${reservation.guestName}: ${bookedFor(reservation, clock)}.`;
