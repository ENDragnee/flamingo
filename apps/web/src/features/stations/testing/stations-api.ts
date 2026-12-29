import { configureApiClient, type Station, type Ticket } from "@waldo/api-client";
import { http, HttpResponse } from "msw";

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

/** The station queue's route, for component tests, on the `queued` tickets of every station. */
export function createStationHandlers(queued: readonly Ticket[], lateTicketMinutes = 15) {
  configureApiClient("http://localhost/api/v1");
  const reads: string[] = [];
  return {
    /** The station of each read so far. */
    reads,
    handlers: [
      http.get<{ station: string }>(
        "*/api/v1/stations/:station/tickets",
        ({ params: { station } }) => {
          reads.push(station);
          const own = queued.filter((ticket) => ticket.station === station);
          return HttpResponse.json({
            data: { station, queued: own, ready: [], served: [], lateTicketMinutes },
          });
        },
      ),
    ],
  };
}
