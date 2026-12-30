import type {
  BookingWithContact,
  CheckIn,
  IdDocumentType,
  RoomBoard,
  RoomStatus,
} from "@waldo/api-client";
import { isUnanswered, refusalOf } from "@/shared/api-refusal";
import { ID_DOCUMENT } from "./bookings";
import type { Problems } from "./booking-form";

/** The guest's ID as typed (EPIC-06/D11). */
export interface IdDraft {
  idDocumentType: NonNullable<IdDocumentType> | "";
  idNumber: string;
}

export const NO_ID: IdDraft = { idDocumentType: "", idNumber: "" };

export const idDraftOf = ({ guest }: BookingWithContact): IdDraft => ({
  idDocumentType: guest.idDocumentType ?? "",
  idNumber: guest.idNumber ?? "",
});

export const ID_DOCUMENTS = Object.entries(ID_DOCUMENT) as readonly [
  NonNullable<IdDocumentType>,
  string,
][];

/** The longest number the API takes. */
export const ID_NUMBER_MAX = 50;

type IdDocument = Pick<CheckIn, "idDocumentType" | "idNumber">;

/** The ID to send, or what to fix first (spec "Check in without an ID"). */
export function readId({
  idDocumentType,
  idNumber,
}: IdDraft): { document: IdDocument; problems?: never } | { document?: never; problems: Problems } {
  const number = idNumber.trim();
  if (idDocumentType && number) return { document: { idDocumentType, idNumber: number } };
  return {
    problems: {
      ...(idDocumentType ? {} : { idDocumentType: "Choose the ID document" }),
      ...(number ? {} : { idNumber: "Enter the ID number" }),
    },
  };
}

/** A room a guest may be checked in to, once it is ready. */
export interface StayRoom {
  id: string;
  number: string;
  status: RoomStatus;
}

/**
 * Whether a stay can be checked in to now (EPIC-06/D3), by the API's dates:
 * before the check-out time the night in progress is yesterday's.
 */
export const startsNow = (
  { checkInDate, checkOutDate }: Pick<BookingWithContact, "checkInDate" | "checkOutDate">,
  { today, currentNight }: Pick<RoomBoard, "today" | "currentNight">,
): boolean => checkInDate !== "" && checkInDate <= today && currentNight < checkOutDate;

/** What became of a check-in: who is in, and where. */
export const checkedInText = ({ guest, room }: BookingWithContact): string =>
  `Checked ${guest.fullName} in${room ? ` to room ${room.number}` : ""}.`;

/** Why the check-in that follows a booking was refused, in the API's words. */
export function checkInRefusalText(error: unknown): string {
  if (isUnanswered(error)) return "No answer came, so the check-in may not have gone through.";
  const { message, fields } = refusalOf(error, {
    changedElsewhere: "Someone else changed the booking meanwhile.",
    notFound: "The booking no longer exists.",
  });
  return Object.values(fields)[0] ?? message;
}
