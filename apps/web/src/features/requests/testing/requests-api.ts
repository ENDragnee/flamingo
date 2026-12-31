import {
  configureApiClient,
  type BookingRequest,
  type BookingRequestList,
  type RequestKind,
  type RequestStatus,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";

/** The API's page size. */
const PAGE = 50;

const HANA = { id: "desk-1", name: "Hana Girma" };

const MINUTE = 60_000;
/** 12:00 in Addis Ababa: request `n` came, or was decided, `n` minutes later. */
const NOON = Date.parse("2027-01-10T09:00:00.000Z");
export const minute = (n: number) => new Date(NOON + n * MINUTE).toISOString();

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
      section: { id: "section-1", name: "Terrace" },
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

/** `GET /requests` as the API answers it, for component tests. */
export function createRequestHandlers(requests: BookingRequest[] = []) {
  configureApiClient("http://localhost/api/v1");
  const server = { requests };
  /** Each read as the API got it: "open", "declined room", "open after 50". */
  const reads: string[] = [];
  return {
    server,
    reads,
    handlers: [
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
