import {
  ApiError,
  type BookingRequest,
  type BookingRequestList,
  type RequestAvailability,
  type RequestKind,
  type RequestStatus,
} from "@waldo/api-client";
import type { Badge } from "@waldo/ui/components/badge";
import type { ComponentProps } from "react";
import { SERVER_UNREACHABLE, SIGNED_OUT } from "@/shared/api-refusal";
import { dateText, nightsListText, nightsText, stayText } from "@/shared/inn-words";
import { partyText } from "@/shared/reservation-words";
import type { VenueClock } from "@/shared/venue-clock";

type Tone = NonNullable<ComponentProps<typeof Badge>["tone"]>;

/** Which requests are shown. The API's cursor belongs to both together (EPIC-08/D9). */
export interface Filter {
  view: RequestStatus;
  /** `all` is both kinds. */
  kind: RequestKind | "all";
}

/** The open requests by kind, whatever is shown. */
export type OpenCounts = BookingRequestList["counts"];

// ── The chips ──────────────────────────────────────────────────────────────

export const viewChips = (counts: OpenCounts | undefined) => [
  { value: "open" as const, label: "Open", count: counts && counts.room + counts.lounge },
  { value: "confirmed" as const, label: "Confirmed" },
  { value: "declined" as const, label: "Declined" },
];

/** The kinds, with their counts beside the open ones only: no others are counted. */
export const kindChips = (view: RequestStatus, counts: OpenCounts | undefined) => {
  const open = view === "open" ? counts : undefined;
  return [
    { value: "all" as const, label: "All" },
    { value: "room" as const, label: "Room", count: open?.room },
    { value: "lounge" as const, label: "Table", count: open?.lounge },
  ];
};

const KIND_WORDS = { all: "", room: "room ", lounge: "table " } as const;

/** The list's name for screen readers: "Open requests", "Declined table requests". */
export const listLabel = ({ view, kind }: Filter): string =>
  `${{ open: "Open", confirmed: "Confirmed", declined: "Declined" }[view]} ${KIND_WORDS[kind]}requests`;

export const emptyText = ({ view, kind }: Filter): string =>
  view === "open"
    ? `No open ${KIND_WORDS[kind]}requests. New ones from the website show here by themselves.`
    : `No ${KIND_WORDS[kind]}requests have been ${view} yet.`;

// ── A card ─────────────────────────────────────────────────────────────────

export const KIND_BADGE: Readonly<Record<RequestKind, { label: string; tone: Tone }>> = {
  room: { label: "Room", tone: "preparing" },
  lounge: { label: "Table", tone: "brand" },
};

/**
 * What the guest asks for: when, and what. The dates and the time are the
 * venue's already, so they are read as they stand.
 */
export function askedText({
  room,
  lounge,
  partySize,
}: Pick<BookingRequest, "room" | "lounge" | "partySize">): { when: string; what: string } {
  const party = partyText(partySize);
  if (room) {
    return {
      when: `${stayText(room)}, ${nightsText(room.nights)}`,
      what: `${room.roomType?.name ?? "Any room type"}, ${party}`,
    };
  }
  return {
    when: lounge ? `${dateText(lounge.date)}, ${lounge.time}` : "",
    what: `${lounge?.section?.name ?? "Any area"}, ${party}`,
  };
}

const SHORT_DATE = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
});

/** The API's hint for an open request (EPIC-08/D10): "Not available on 13 Jan". */
export function availabilityOf(
  availability: RequestAvailability,
): { label: string; tone: Tone } | null {
  switch (availability?.verdict) {
    case "free":
      return { label: "Free", tone: "ready" };
    case "date_passed":
      return { label: "Date passed", tone: "neutral" };
    case "not_available": {
      const nights = nightsListText(availability.fullNights, (date) =>
        SHORT_DATE.format(new Date(date)),
      );
      const on = availability.fullNights.length > 1 ? "on the nights of" : "on";
      return { label: `Not available${nights && ` ${on} ${nights}`}`, tone: "trouble" };
    }
    default:
      return null;
  }
}

/** How long ago a request came: "just now", "5 min ago", "3 h ago", "2 days ago". */
export function ageText(since: string, now: number): string {
  // The device's clock may be behind the server's.
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

/** "Declined by Hana Girma, Wed 30 Dec 20:00". `null` while it is open. */
export function decidedText(
  { status, decidedBy, decidedAt }: Pick<BookingRequest, "status" | "decidedBy" | "decidedAt">,
  clock: VenueClock,
): string | null {
  if (status === "open") return null;
  const who = `${status === "confirmed" ? "Confirmed" : "Declined"}${decidedBy ? ` by ${decidedBy.name}` : ""}`;
  return decidedAt ? `${who}, ${clock.date(decidedAt)} ${clock.time(decidedAt)}` : who;
}

// ── Reading in pages ───────────────────────────────────────────────────────

/** The pages read so far, each from the end of the one before it. */
export interface Loaded {
  pages: BookingRequestList[];
  /** Why the page asked for by "Load more" did not come; the others are kept. */
  moreError: unknown;
}

/**
 * What "Load more" asks of a read: only the page after the loaded ones, or
 * that page together with reading the loaded ones again. `null` is a live
 * read, for the loaded ones alone.
 */
export type More = "next" | "with-the-rest" | null;

/**
 * Reads the list to the depth its reader has reached. Every page starts
 * where the one before it ended, so no request is in two pages or in none,
 * however many were decided since. A list that was shown to its end is read
 * to its end again, so the request that starts another page shows as well.
 */
export async function readPages(
  read: (cursor: string | null) => Promise<BookingRequestList>,
  loaded: Loaded | undefined,
  more: More,
): Promise<Loaded> {
  const before = loaded?.pages ?? [];
  const wasWhole = before.length > 0 && before.at(-1)!.nextCursor === null;
  const depth = Math.max(1, before.length + (wasWhole ? 1 : 0));

  const pages = more === "next" ? [...before] : [];
  while (pages.length < depth) {
    const cursor = pages.at(-1)?.nextCursor ?? null;
    if (pages.length > 0 && cursor === null) break;
    pages.push(await read(cursor));
  }

  const cursor = pages.at(-1)?.nextCursor;
  if (!more || !cursor) return { pages, moreError: null };
  try {
    return { pages: [...pages, await read(cursor)], moreError: null };
  } catch (error) {
    if (isRefused(error)) throw error;
    return { pages, moreError: error };
  }
}

/** Requests are switched off, or their role lost the permission: the guests' details must go too. */
export const isRefused = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 403;

/** Why a read got no answer; `otherwise` when there is nothing staff can do about it. */
export function readProblem(error: unknown, otherwise: string): string {
  if (isRefused(error)) {
    return "You can't see the website's requests. They are switched off, or your role doesn't include them. Ask admin.";
  }
  if (error instanceof ApiError) {
    if (error.status === 0) return SERVER_UNREACHABLE;
    if (error.code === "unauthenticated") return SIGNED_OUT;
  }
  return otherwise;
}
