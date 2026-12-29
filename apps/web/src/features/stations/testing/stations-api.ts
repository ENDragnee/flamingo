import { configureApiClient, type Station, type Ticket } from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { refuse } from "@/shared/testing/refusals";

/** A queued ticket: "K-110" for kitchen 110. */
export const queuedTicket = (
  station: Station,
  number: number,
  approvedAt: string,
  ticket: Partial<Ticket> = {},
): Ticket => ({
  id: `${station}-${number}`,
  station,
  number,
  label: `${station === "bar" ? "B" : "K"}-${number}`,
  status: "queued",
  bill: { id: "bill-1", label: "Table 2", kind: "table" },
  owner: { id: "waiter-1", name: "Hana Girma" },
  items: [{ itemName: "Tibs", serveName: "Regular", quantity: 1, note: null }],
  approvedAt,
  readyAt: null,
  servedAt: null,
  version: 0,
  ...ticket,
});

/** An action as the API got it. */
export interface Received {
  id: string;
  action: "ready" | "counter-serve";
  key: string | null;
}

/** The station routes, for component tests, on the `tickets` of every station. */
export function createStationHandlers(tickets: readonly Ticket[], lateTicketMinutes = 15) {
  configureApiClient("http://localhost/api/v1");
  let all = [...tickets];
  const reads: string[] = [];
  const received: Received[] = [];

  /** Moves the ticket on from one of `from`, or `null` when it is past them. */
  const move = (id: string, from: Ticket["status"][], change: Partial<Ticket>) => {
    const ticket = all.find((one) => one.id === id && from.includes(one.status));
    if (!ticket) return null;
    const moved = { ...ticket, ...change, version: ticket.version + 1 };
    all = all.map((one) => (one === ticket ? moved : one));
    return moved;
  };
  const answer = (ticket: Ticket | null) =>
    ticket
      ? HttpResponse.json({ data: ticket })
      : refuse(409, "record_changed", "This ticket was already handled");
  const now = () => new Date().toISOString();

  return {
    /** The station of each read so far. */
    reads,
    received,
    /** Someone else marks the ticket ready; this screen has not heard yet. */
    readyElsewhere: (id: string) => move(id, ["queued"], { status: "ready", readyAt: now() }),
    handlers: [
      http.get<{ station: string }>(
        "*/api/v1/stations/:station/tickets",
        ({ params: { station } }) => {
          reads.push(station);
          const at = (status: Ticket["status"]) =>
            all.filter((ticket) => ticket.station === station && ticket.status === status);
          return HttpResponse.json({
            data: {
              station,
              queued: at("queued"),
              ready: at("ready"),
              served: at("served"),
              lateTicketMinutes,
            },
          });
        },
      ),
      http.post<{ id: string }>("*/api/v1/tickets/:id/ready", ({ request, params: { id } }) => {
        received.push({ id, action: "ready", key: request.headers.get("idempotency-key") });
        return answer(move(id, ["queued"], { status: "ready", readyAt: now() }));
      }),
      http.post<{ id: string }>(
        "*/api/v1/tickets/:id/counter-serve",
        ({ request, params: { id } }) => {
          received.push({
            id,
            action: "counter-serve",
            key: request.headers.get("idempotency-key"),
          });
          return answer(
            move(id, ["queued", "ready"], { status: "served", readyAt: now(), servedAt: now() }),
          );
        },
      ),
    ],
  };
}
