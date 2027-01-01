import type { ReservationStatus } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { makeTestQueryClient, renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { ABEL, atTable, booking, createReservationHandlers, ME } from "../testing/reservations-api";
import { Reservations } from "./reservations.client";

const screenFor = (staffId: string, isWaiter: boolean) => (
  <Reservations
    staffId={staffId}
    isWaiter={isWaiter}
    mayClose={false}
    maySeat={false}
    seater={{ unassigned: "nobody", opensBills: false }}
    timeZone="Africa/Addis_Ababa"
  />
);

function show(lounge: Parameters<typeof createReservationHandlers>[0], { isWaiter = false } = {}) {
  const api = createReservationHandlers(lounge);
  server.use(...api.handlers);
  const { queryClient } = renderWithProviders(screenFor(ME.id, isWaiter));
  return { ...api, queryClient, user: userEvent.setup() };
}

const chip = (name: string | RegExp) => screen.findByRole("button", { name });
const rows = async (view: string) =>
  within(await screen.findByRole("list", { name: view })).getAllByRole("listitem");
const row = async (guestName: string) => (await screen.findByText(guestName)).closest("li")!;

describe("Reservations", () => {
  it("shows each reservation's guest, party, time, length, place, phone and note", async () => {
    show({
      lists: {
        today: [
          booking("Rahel Abebe", { startsAt: "2026-12-30T16:00:00.000Z", partySize: 1 }),
          booking("Henok Tilahun", {
            ...atTable("V1"),
            section: { id: "section-2", name: "VIP" },
            partySize: 8,
            minutes: 180,
            phone: "+251911700800",
            note: "Birthday",
          }),
        ],
      },
    });
    const [rahel, henok] = await rows("Today");
    expect(rahel).toHaveTextContent("19:00Wed 30 Dec2 hRahel Abebe, 1 guestAny table in Lounge");
    expect(henok).toHaveTextContent("20:00Wed 30 Dec3 hHenok Tilahun, 8 guests");
    expect(henok).toHaveTextContent("+251911700800");
    expect(henok).toHaveTextContent("Birthday");
    expect(henok).toHaveTextContent("V1 VIP");
  });

  it.each<[ReservationStatus, string]>([
    ["booked", "Booked"],
    ["seated", "Seated"],
    ["completed", "Finished"],
    ["cancelled", "Cancelled"],
    ["no_show", "No-show"],
  ])("shows %s as %j", async (status, text) => {
    show({ lists: { today: [booking("Saba", { status })] } });
    expect(within(await row("Saba")).getByText(text)).toBeVisible();
  });

  it("marks only the guest who is over 30 minutes late", async () => {
    show({ lists: { today: [booking("Saba", { late: true }), booking("Rahel")] } });
    expect(within(await row("Saba")).getByText("Over 30 min late")).toBeVisible();
    expect(await row("Rahel")).not.toHaveTextContent("late");
  });

  it("switches between Today, Coming up and Past, each chip with its count", async () => {
    const { user } = show({
      lists: {
        today: [booking("Saba")],
        upcoming: [booking("Nardos"), booking("Liya")],
        past: [booking("Yared", { late: true })],
      },
    });
    expect(await chip("Today 1")).toHaveAttribute("aria-pressed", "true");
    await user.click(await chip("Coming up 2"));
    expect(await rows("Coming up")).toHaveLength(2);
    expect(screen.queryByText("Saba")).not.toBeInTheDocument();
    expect(await chip("Coming up 2")).toHaveAttribute("aria-pressed", "true");

    await user.click(await chip("Past 1"));
    expect(await rows("Past")).toHaveLength(1);
    expect(within(await row("Yared")).getByText("Not closed")).toBeVisible();
  });

  it("never shows one view's rows under another's chip while that is read", async () => {
    const { user } = show({ lists: { today: [booking("Saba")] } });
    await row("Saba");
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(http.get("*/api/v1/reservations", async () => void (await held)));
    await user.click(await chip(/^Past/));
    expect(screen.queryByText("Saba")).not.toBeInTheDocument();
    expect(await chip("Today 1")).toBeVisible();
    answer();
    expect(await screen.findByText("No past reservations.")).toBeVisible();
  });

  it("follows the frame's refetch, with no read of its own", async () => {
    const { queryClient, elsewhere, reads } = show({ lists: { today: [booking("Saba")] } });
    await row("Saba");
    elsewhere("today", [booking("Saba", { status: "cancelled" })]);
    expect(reads).toEqual(["today"]);
    // What the staff frame's listener does on a signal (ARCH-007 §7).
    await queryClient.invalidateQueries();
    expect(await within(await row("Saba")).findByText("Cancelled")).toBeVisible();
    expect(reads).toEqual(["today", "today"]);
  });

  it("says so when the list cannot be read", async () => {
    createReservationHandlers();
    server.use(http.get("*/api/v1/reservations", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(screenFor(ME.id, false));
    expect(await screen.findByText(/Couldn't load the reservations/)).toHaveRole("alert");
  });

  it("gives front desk every reservation, and no choice of tables", async () => {
    const { reads } = show({
      lists: { today: [booking("Saba", atTable("V1"))] },
      tables: { V1: ABEL },
    });
    await row("Saba");
    expect(screen.queryByRole("button", { name: "My tables" })).not.toBeInTheDocument();
    expect(reads).toEqual(["today"]);
  });

  it("does not show one person's phone numbers to the next on the same device", async () => {
    const { handlers } = createReservationHandlers({
      lists: { today: [booking("Saba", { phone: "+251911700800" })] },
    });
    server.use(...handlers);
    const queryClient = makeTestQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 30_000 } });
    const first = renderWithProviders(screenFor("desk-1", false), { queryClient });
    expect(await screen.findByText("+251911700800")).toBeVisible();
    first.unmount();

    // The API leaves the phone out for a waiter.
    server.use(...createReservationHandlers({ lists: { today: [booking("Saba")] } }).handlers);
    renderWithProviders(screenFor(ME.id, true), { queryClient });
    expect(screen.queryByText("+251911700800")).not.toBeInTheDocument();
    expect(await row("Saba")).not.toHaveTextContent("+251");
  });
});

describe("Reservations for a waiter", () => {
  const lounge = {
    lists: {
      today: [
        booking("Mine", atTable("V1")),
        booking("Abel's", atTable("V2")),
        booking("Nobody's", atTable("V3")),
        booking("Section"),
      ],
      upcoming: [booking("Later", atTable("V2"))],
    },
    tables: { V1: ME, V2: ABEL, V3: null },
  };

  it("starts Today on their tables, unassigned tables and section bookings, with All beside it", async () => {
    const { user } = show(lounge, { isWaiter: true });
    expect(await rows("Today")).toHaveLength(3);
    expect(screen.queryByText("Abel's")).not.toBeInTheDocument();
    expect(await chip("My tables")).toHaveAttribute("aria-pressed", "true");
    // The chip counts everyone's, as "All" shows.
    expect(await chip("Today 4")).toBeVisible();

    await user.click(await chip("All"));
    expect(await rows("Today")).toHaveLength(4);
    await user.click(await chip("My tables"));
    expect(await rows("Today")).toHaveLength(3);
  });

  it("shows everyone's in Coming up, where nobody has the table yet", async () => {
    const { user } = show(lounge, { isWaiter: true });
    await user.click(await chip("Coming up 1"));
    expect(await row("Later")).toBeVisible();
    expect(screen.queryByRole("button", { name: "All" })).not.toBeInTheDocument();
  });

  it("tells apart none for their tables and none at all", async () => {
    const { elsewhere, queryClient } = show(
      { lists: { today: [booking("Abel's", atTable("V2"))] }, tables: { V2: ABEL } },
      { isWaiter: true },
    );
    expect(await screen.findByText("None for your tables today.")).toBeVisible();
    elsewhere("today", []);
    await queryClient.invalidateQueries();
    expect(await screen.findByText("No reservations today.")).toBeVisible();
  });

  it("hides nothing when it cannot tell whose the tables are", async () => {
    const { handlers } = createReservationHandlers(lounge);
    server.use(...handlers);
    server.use(http.get("*/api/v1/floor", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(screenFor(ME.id, true));
    await waitFor(async () => expect(await rows("Today")).toHaveLength(4));
    expect(screen.getByText(/Couldn't check which tables are yours/)).toBeVisible();
  });
});
