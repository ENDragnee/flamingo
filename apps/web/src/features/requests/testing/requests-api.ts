import {
  configureApiClient,
  type BookingRequest,
  type BookingRequestDetail,
  type BookingRequestList,
  type ConfirmLoungeRequest,
  type ConfirmRoomRequest,
  type DeclineRequest,
  type RequestKind,
  type RequestStatus,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { changed, refuse } from "@/shared/testing/refusals";
import type { Allowed } from "../view-models/deciding";

/** The API's page size. */
const PAGE = 50;

const HANA = { id: "desk-1", name: "Hana Girma" };

const MINUTE = 60_000;
/** 12:00 in Addis Ababa: request `n` came, or was decided, `n` minutes later. */
const NOON = Date.parse("2027-01-10T09:00:00.000Z");
export const minute = (n: number) => new Date(NOON + n * MINUTE).toISOString();

/** Admin, with the inn and the lounge on. */
export const MAY_ALL: Allowed = {
  book: true,
  linkBooking: true,
  reserve: true,
  seesTables: true,
  linkReservation: true,
  decline: true,
};

/** Front desk can't read the tables yet (EPIC-05, task 2.8). */
export const FRONT_DESK_MAY: Allowed = { ...MAY_ALL, seesTables: false };

/** The contract takes UUIDs only. */
export const TERRACE = { id: "0198f000-0000-7000-8000-00000000000a", name: "Terrace" };

/** An open room request for 12 to 14 January, for 2 guests. */
export const roomRequest = (
  guestName: string,
  request: Partial<BookingRequest> = {},
): BookingRequest => ({
  id: `request-${guestName}`,
  kind: "room",
  status: "open",
  guestName,
  phone: "+251911234567",
  partySize: 2,
  note: null,
  room: {
    checkInDate: "2027-01-12",
    checkOutDate: "2027-01-14",
    nights: 2,
    roomType: { id: "type-1", name: "Deluxe Double" },
  },
  lounge: null,
  createdAt: minute(0),
  datePassed: false,
  availability: { verdict: "free", freeCount: 1, fullNights: [] },
  decidedBy: null,
  decidedAt: null,
  declineReason: null,
  booking: null,
  reservation: null,
  version: 0,
  ...request,
});

/** An open request for a Terrace table on 20 January at 20:00 in Addis Ababa, for 6 guests. */
export const tableRequest = (
  guestName: string,
  request: Partial<BookingRequest> = {},
): BookingRequest =>
  roomRequest(guestName, {
    kind: "lounge",
    partySize: 6,
    room: null,
    lounge: {
      date: "2027-01-20",
      time: "20:00",
      startsAt: "2027-01-20T17:00:00.000Z",
      section: TERRACE,
    },
    ...request,
  });

/** What makes a request a decided one. */
export const decided = (
  status: "confirmed" | "declined",
  at = minute(0),
): Partial<BookingRequest> => ({
  status,
  availability: null,
  decidedBy: HANA,
  decidedAt: at,
  version: 1,
});

/** `count` open requests, a minute apart: "Guest 1" came first. */
export const many = (count: number): BookingRequest[] =>
  Array.from({ length: count }, (_, index) =>
    roomRequest(`Guest ${index + 1}`, { createdAt: minute(index + 1) }),
  );

const keyOf = ({ status, createdAt, decidedAt }: BookingRequest) =>
  Date.parse(status === "open" ? createdAt : decidedAt!);

/** What the inn's or the lounge's form starts from, as the API fills it in (EPIC-08/D9). */
const prefillOf = ({
  status,
  room,
  lounge,
  guestName,
  phone,
  partySize,
  note,
}: BookingRequest): BookingRequestDetail["prefill"] => {
  if (status !== "open") return null;
  if (lounge) {
    return {
      kind: "lounge",
      reservation: {
        guestName,
        phone,
        partySize,
        date: lounge.date,
        time: lounge.time,
        minutes: 120,
        ...(lounge.section && { sectionId: lounge.section.id }),
        ...(note && { note }),
      },
    };
  }
  return room
    ? {
        kind: "room",
        booking: {
          fullName: guestName,
          surname: guestName.split(" ").at(-1)!,
          phone,
          guests: partySize,
          checkInDate: room.checkInDate,
          checkOutDate: room.checkOutDate,
          ...(room.roomType && { roomTypeId: room.roomType.id }),
          ...(note && { note }),
        },
      }
    : null;
};

/** One decision as the API got it. */
export interface Sent {
  /** "decline request-Abebe". */
  what: string;
  key: string | null;
  body: unknown;
}

/** The requests' routes as the API answers them, for component tests. */
export function createRequestHandlers(requests: BookingRequest[] = []) {
  configureApiClient("http://localhost/api/v1");
  const server = { requests };
  /** Each read as the API got it: "open", "declined room", "open after 50". */
  const reads: string[] = [];
  const sent: Sent[] = [];
  /** Decides an open request, or refuses as the API does (EPIC-08/D14). */
  const decide = async <Body extends { version: number }>(
    request: Request,
    id: unknown,
    decision: (body: Body, one: BookingRequest) => Partial<BookingRequest>,
  ) => {
    const body = (await request.json()) as Body;
    const what = `${new URL(request.url).pathname.split("/").at(-1)} ${String(id)}`;
    sent.push({ what, key: request.headers.get("idempotency-key"), body });
    const one = server.requests.find((other) => other.id === id);
    if (!one) return refuse(404, "not_found", "No such request");
    if (one.status !== "open") {
      return refuse(409, "conflict", "This request has already been decided", {
        reason: "not_open",
        status: one.status,
      });
    }
    if (one.version !== body.version) return changed();
    const now = { ...one, ...decision(body, one) };
    server.requests = server.requests.map((other) => (other.id === id ? now : other));
    return HttpResponse.json({ data: now });
  };
  return {
    server,
    reads,
    /** Each decision, those refused included. */
    sent,
    handlers: [
      http.get("*/api/v1/requests/:id", ({ params }) => {
        const one = server.requests.find(({ id }) => id === params["id"]);
        return one
          ? HttpResponse.json({ data: { ...one, prefill: prefillOf(one) } })
          : refuse(404, "not_found", "No such request");
      }),
      http.post("*/api/v1/requests/:id/booking", ({ request, params }) =>
        decide<ConfirmRoomRequest>(request, params["id"], ({ bookingId }, { guestName }) => ({
          ...decided("confirmed"),
          booking: {
            id: bookingId ?? "booking-new",
            status: "booked",
            label: `${guestName}, 12–14 Jan`,
          },
        })),
      ),
      http.post("*/api/v1/requests/:id/reservation", ({ request, params }) =>
        decide<ConfirmLoungeRequest>(request, params["id"], ({ reservationId }, { guestName }) => ({
          ...decided("confirmed"),
          reservation: {
            id: reservationId ?? "reservation-new",
            status: "booked",
            label: `${guestName}, Wed 20 Jan 20:00`,
          },
        })),
      ),
      http.post("*/api/v1/requests/:id/decline", ({ request, params }) =>
        decide<DeclineRequest>(request, params["id"], ({ reason }) => ({
          ...decided("declined"),
          declineReason: reason,
        })),
      ),
      http.get("*/api/v1/requests", ({ request }) => {
        const params = new URL(request.url).searchParams;
        const view = (params.get("view") ?? "open") as RequestStatus;
        const kind = params.get("kind") as RequestKind | null;
        const cursor = params.get("cursor");
        reads.push([view, kind, cursor && `after ${cursor}`].filter(Boolean).join(" "));
        const direction = view === "open" ? 1 : -1;
        const matching = server.requests
          .filter((one) => one.status === view && (!kind || one.kind === kind))
          .sort((a, b) => direction * (keyOf(a) - keyOf(b)));
        // From the last row's place in time, whether that row is still there or not.
        const after = matching.filter(
          (one) => cursor === null || direction * (keyOf(one) - minuteOf(cursor)) > 0,
        );
        const page = after.slice(0, PAGE);
        const open = (of: RequestKind) =>
          server.requests.filter((one) => one.status === "open" && one.kind === of).length;
        const data: BookingRequestList = {
          requests: page,
          nextCursor: after.length > PAGE ? String((keyOf(page.at(-1)!) - NOON) / MINUTE) : null,
          counts: { room: open("room"), lounge: open("lounge") },
        };
        return HttpResponse.json({ data });
      }),
    ],
  };
}

const minuteOf = (cursor: string) => NOON + Number(cursor) * MINUTE;
