import {
  configureApiClient,
  type Bill,
  type OpenTabSummary,
  type TableBoard,
  type TableCall,
  type UpcomingReservation,
  type UpcomingReservations,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { refuse } from "@/shared/testing/refusals";
import type { BoardTable } from "../view-models/tables";

/** The signed-in person, and another waiter. */
export const ME = { id: "waiter-1", name: "Hana Girma" };
export const ABEL = { id: "waiter-2", name: "Abel Tesfaye" };

/** A free, unassigned table: "V1" has the id `table-V1`. */
export const boardTable = (label: string, table: Partial<BoardTable> = {}): BoardTable => ({
  id: `table-${label}`,
  label,
  seats: 4,
  waiter: null,
  bill: null,
  call: null,
  ...table,
});

export const tabNamed = (tabName: string, tab: Partial<OpenTabSummary> = {}): OpenTabSummary => ({
  id: `tab-${tabName}`,
  tabName,
  owner: ME,
  total: 0,
  openedAt: new Date().toISOString(),
  ...tab,
});

export const callFrom = (table: BoardTable, call: Partial<TableCall> = {}): TableCall => ({
  id: `call-${table.label}`,
  table: { id: table.id, label: table.label, sectionName: "Lounge" },
  status: "open",
  waiter: table.waiter,
  createdAt: new Date().toISOString(),
  attendedAt: null,
  attendedBy: null,
  ...call,
});

/** A table's booking for 4 guests at 20:00 in Addis Ababa. */
export const bookingAt = (
  label: string,
  guestName: string,
  reservation: Partial<UpcomingReservation> = {},
): UpcomingReservations["tables"][number] => ({
  tableId: `table-${label}`,
  reservation: {
    id: `reservation-${guestName}`,
    guestName,
    partySize: 4,
    startsAt: "2026-12-30T17:00:00.000Z",
    endsAt: "2026-12-30T19:00:00.000Z",
    late: false,
    ...reservation,
  },
});

interface Floor {
  /** The Lounge's tables; `sections` for more than one section. */
  tables?: BoardTable[];
  sections?: TableBoard["sections"];
  tabs?: OpenTabSummary[];
  calls?: TableCall[];
  /** The board's bookings, for tables and for sections. */
  upcoming?: Partial<UpcomingReservations>;
  dayOpen?: boolean;
}

/** The floor's routes for component tests, with the server's rules, as `ME`. */
export function createFloorHandlers({ dayOpen = true, ...floor }: Floor = {}) {
  configureApiClient("http://localhost/api/v1");
  const sections = structuredClone(
    floor.sections ?? [{ id: "section-1", name: "Lounge", tables: floor.tables ?? [] }],
  );
  let tabs = [...(floor.tabs ?? [])];
  let calls = [...(floor.calls ?? [])];
  let upcoming: UpcomingReservations = { tables: [], sections: [], ...floor.upcoming };
  /** How many times the bookings were asked for. */
  const upcomingReads = { count: 0 };
  /** Each write as the API got it: "POST /bills table-V1". */
  const received: string[] = [];
  const attendKeys: (string | null)[] = [];

  const tableOf = (id: string) => sections.flatMap((s) => s.tables).find((t) => t.id === id);
  const answer = (id: string) => HttpResponse.json({ data: { id } as Bill });
  const noDay = () =>
    refuse(409, "conflict", "The day has not been opened yet. Ask the cashier.", {
      reason: "day_not_open",
    });
  const refusedTable = (table: BoardTable | undefined) => {
    if (!table) return refuse(404, "not_found", "No such table");
    if (table.waiter && table.waiter.id !== ME.id) {
      return refuse(403, "forbidden", "This table is assigned to another waiter", {
        reason: "table_locked",
      });
    }
    return null;
  };
  const addTab = (tabName: string) => {
    const tab = tabNamed(tabName);
    tabs = [...tabs, tab];
    return tab;
  };

  return {
    received,
    attendKeys,
    upcomingReads,
    /** What others do; this screen has not heard yet. */
    elsewhere: {
      change: (label: string, change: Partial<BoardTable>) =>
        Object.assign(tableOf(`table-${label}`)!, change),
      openTab: addTab,
      book: (now: Partial<UpcomingReservations>) => {
        upcoming = { tables: [], sections: [], ...now };
      },
      attend: (id: string) => {
        calls = calls.filter((call) => call.id !== id);
      },
    },
    handlers: [
      http.get("*/api/v1/floor", () => HttpResponse.json({ data: { sections } })),
      http.get("*/api/v1/reservations/upcoming", () => {
        upcomingReads.count += 1;
        return HttpResponse.json({ data: upcoming });
      }),
      http.get("*/api/v1/tabs", () => HttpResponse.json({ data: tabs })),
      http.get("*/api/v1/calls", () => HttpResponse.json({ data: calls })),
      http.post<never, { tableId: string }>("*/api/v1/bills", async ({ request }) => {
        const { tableId } = await request.json();
        received.push(`POST /bills ${tableId}`);
        const table = tableOf(tableId);
        const refused = refusedTable(table);
        if (refused) return refused;
        if (table!.bill) return answer(table!.bill.id);
        if (!dayOpen) return noDay();
        const id = `bill-${table!.label}`;
        table!.bill = { id, owner: ME, total: 0, status: "seated" };
        return answer(id);
      }),
      http.post<never, { tabName: string }>("*/api/v1/tabs", async ({ request }) => {
        const { tabName } = await request.json();
        received.push(`POST /tabs ${tabName}`);
        return dayOpen ? answer(addTab(tabName).id) : noDay();
      }),
      http.post<{ id: string }, { tableId: string }>(
        "*/api/v1/tabs/:id/move",
        async ({ request, params: { id } }) => {
          const { tableId } = await request.json();
          received.push(`POST /tabs/${id}/move ${tableId}`);
          const tab = tabs.find((one) => one.id === id);
          if (!tab) return refuse(409, "record_changed", "This record was already handled");
          const table = tableOf(tableId);
          const refused = refusedTable(table);
          if (refused) return refused;
          if (table!.bill) return refuse(409, "conflict", "That table already has a bill");
          table!.bill = { id, owner: tab.owner, total: tab.total, status: "seated" };
          tabs = tabs.filter((one) => one !== tab);
          return answer(id);
        },
      ),
      http.post<{ id: string }>("*/api/v1/calls/:id/attend", ({ request, params: { id } }) => {
        received.push(`POST /calls/${id}/attend`);
        attendKeys.push(request.headers.get("idempotency-key"));
        const call = calls.find((one) => one.id === id);
        if (!call) return refuse(409, "record_changed", "This record was already handled");
        calls = calls.filter((one) => one !== call);
        return HttpResponse.json({ data: { ...call, status: "attended", attendedBy: ME } });
      }),
    ],
  };
}
