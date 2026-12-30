import type { CreateRoomType, RoomType } from "@waldo/api-client";
import { MAX_PRICE_SANTIM, MAX_ROOM_GUESTS } from "@waldo/contracts";
import { parseEtb } from "@waldo/shared";
import { refusalOf, type Refusal } from "@/shared/api-refusal";

/** Messages by field, named as the server names them. */
export type Problems = Readonly<Record<string, string>>;

export const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** A room type as typed; the rate in birr. */
export interface RoomTypeDraft {
  name: string;
  maxGuests: string;
  nightlyRate: string;
  description: string;
}

export const EMPTY_TYPE: RoomTypeDraft = {
  name: "",
  maxGuests: "",
  nightlyRate: "",
  description: "",
};

export const roomTypeDraft = (type: RoomType): RoomTypeDraft => ({
  name: type.name,
  maxGuests: String(type.maxGuests),
  nightlyRate: (type.nightlyRate / 100).toFixed(type.nightlyRate % 100 === 0 ? 0 : 2),
  description: type.description ?? "",
});

/** What is wrong with a rate, or `null` (spec "Rate not positive"). */
function rateProblem(rate: number | null): string | null {
  if (rate === null) return "Enter the rate in birr, like 3500 or 3500.50";
  if (rate < 100) return "Enter a rate of at least 1 ETB";
  return rate > MAX_PRICE_SANTIM ? "Enter a smaller rate" : null;
}

/** The room type to send, or what to fix first (EPIC-06/D4). */
export function readRoomType(
  draft: RoomTypeDraft,
): { details: CreateRoomType; problems?: never } | { details?: never; problems: Problems } {
  const name = draft.name.trim();
  const description = draft.description.trim();
  const typed = draft.maxGuests.trim();
  const maxGuests = /^\d{1,2}$/.test(typed) ? Number(typed) : 0;
  const nightlyRate = parseEtb(draft.nightlyRate);
  const wrongRate = rateProblem(nightlyRate);
  const problems: Problems = {
    ...(name ? {} : { name: "Enter a name, like Deluxe Double" }),
    ...(maxGuests >= 1 && maxGuests <= MAX_ROOM_GUESTS
      ? {}
      : { maxGuests: `Enter how many guests, from 1 to ${MAX_ROOM_GUESTS}` }),
    ...(wrongRate ? { nightlyRate: wrongRate } : {}),
  };
  if (nightlyRate === null || Object.keys(problems).length > 0) return { problems };
  // Left out, the API clears it.
  return { details: { name, maxGuests, nightlyRate, ...(description ? { description } : {}) } };
}

/** Whether the form says anything other than what is saved. */
export const isTypeChanged = (draft: RoomTypeDraft, saved: RoomType): boolean =>
  JSON.stringify(readRoomType(draft)) !== JSON.stringify(readRoomType(roomTypeDraft(saved)));

export const roomTypeRefusalOf = (error: unknown): Refusal =>
  refusalOf(error, {
    changedElsewhere:
      "Someone else changed this room type meanwhile, so yours was not saved. This is how it is now.",
    notFound: "This room type no longer exists. Reload the page.",
  });
