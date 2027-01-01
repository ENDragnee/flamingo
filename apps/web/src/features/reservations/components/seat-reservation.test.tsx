import type { Reservation, SeatableTable } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { seaterOf } from "@/shared/seat-reservation";
import { refuse } from "@/shared/testing/refusals";
import { ABEL, atTable, booking, ME } from "../testing/reservations-api";
import {
  createSeatingHandlers,
  DAY_NOT_OPEN,
  freeTable,
  HAS_BILL,
  ON_SHIFT,
  OVERLAP,
  refuseNext,
  refuseWaiter,
  TOO_LATE,
} from "../testing/seating-api";
import { Reservations } from "./reservations.client";
import { SeatReservation } from "./seat-reservation.client";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
beforeEach(() => push.mockReset());

const ROLES = {
  waiter: seaterOf({ opensBills: true, listsWaiters: false }),
  admin: seaterOf({ opensBills: true, listsWaiters: true }),
  desk: seaterOf({ opensBills: false, listsWaiters: false }),
};
type Role = keyof typeof ROLES;

/** A 2-hour booking that starts `minutes` from now. */
const due = (guestName: string, minutes: number, rest: Partial<Reservation> = {}) => {
  const start = Date.now() + minutes * 60_000;
  return booking(guestName, {
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + 120 * 60_000).toISOString(),
    ...rest,
  });
};
const atV1 = () => due("Saba", 30, atTable("V1"));
const anyTable = () => due("Saba", 30);
const V1 = freeTable("V1", { booked: true });

function show(
  role: Role,
  reservations: Reservation[],
  free: SeatableTable[],
  { maySeat = true } = {},
) {
  const api = createSeatingHandlers(reservations, free);
  server.use(...api.handlers);
  const view = renderWithProviders(
    <Reservations
      staffId={ME.id}
      isWaiter={false}
      mayClose
      maySeat={maySeat}
      seater={ROLES[role]}
      timeZone="Africa/Addis_Ababa"
    />,
  );
  return { ...api, ...view, user: userEvent.setup() };
}

const row = () => screen.getAllByRole("listitem", { hidden: true })[0]!;
const tapSeat = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(await screen.findByRole("button", { name: "Seat Saba" }));
const openSheet = async (user: ReturnType<typeof userEvent.setup>) => {
  await tapSeat(user);
  return within(await screen.findByRole("dialog", { name: "Seat Saba" }));
};
const sheetGone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

describe("Seat is offered", () => {
  it("from 2 hours before the start until the end, on a booked row only", async () => {
    show(
      "waiter",
      [
        due("Early", 125),
        due("Soon", 115),
        due("Running", -110),
        due("Ended", -121),
        due("Here", 0, { status: "seated" }),
      ],
      [],
    );
    await screen.findByRole("button", { name: "Close Early" });
    expect(
      screen.getAllByRole("button", { name: /^Seat / }).map(({ textContent }) => textContent),
    ).toEqual(["Seat Soon", "Seat Running"]);
  });

  it("to nobody who may not seat guests", async () => {
    show("desk", [atV1()], [V1], { maySeat: false });
    await screen.findByRole("button", { name: "Close Saba" });
    expect(screen.queryByRole("button", { name: /^Seat/ })).not.toBeInTheDocument();
  });
});

describe("The booked table is free", () => {
  it("a waiter seats there in one tap, gets the bill of a table nobody has, and goes to it", async () => {
    const { user, seated } = show("waiter", [atV1()], [V1, freeTable("L2")]);
    await tapSeat(user);
    await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith("/floor/bills/bill-1"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(seated).toEqual([
      { id: "reservation-Saba", body: { tableId: "table-V1" }, key: expect.any(String) },
    ]);
  });

  it("front desk seats at a waiter's table, and stays on the list", async () => {
    const { user, seated } = show("desk", [atV1()], [{ ...V1, waiter: ABEL }]);
    await tapSeat(user);
    expect(await screen.findByText("Saba is seated at V1.")).toBeVisible();
    expect(await within(row()).findByText("Seated")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Seat Saba" })).not.toBeInTheDocument();
    expect(row()).toHaveFocus();
    expect(push).not.toHaveBeenCalled();
    expect(seated.map(({ body }) => body)).toEqual([{ tableId: "table-V1" }]);
  });

  it("sends one request for two quick taps", async () => {
    const { user, seated } = show("waiter", [atV1()], [V1]);
    await user.dblClick(await screen.findByRole("button", { name: "Seat Saba" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(seated).toHaveLength(1);
  });
});

describe("The free tables", () => {
  it("a section booking always picks one, with what there is to know of each", async () => {
    const { user, seated } = show(
      "waiter",
      [due("Saba", 30, { partySize: 6 })],
      [freeTable("L2", { overCapacity: true }), freeTable("L3", { seats: 8, waiter: ABEL })],
    );
    const sheet = await openSheet(user);
    expect(sheet.getByText("6 guests, any table in Lounge")).toBeVisible();
    expect(sheet.getByText("Choose a free table in Lounge.")).toBeVisible();
    const tables = sheet.getAllByRole("button", { name: /^L/ });
    expect(tables[0]).toHaveTextContent("Seats 4, too small for 6 No waiter, so the bill is yours");
    expect(tables[1]).toHaveTextContent("Seats 8 Abel Tesfaye");
    await user.click(tables[1]!);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/floor/bills/bill-1"));
    await sheetGone();
    expect(seated.map(({ body }) => body)).toEqual([{ tableId: "table-L3" }]);
  });

  it("are for another one when the booked table is in use", async () => {
    const { user } = show("waiter", [atV1()], [freeTable("L2")]);
    const sheet = await openSheet(user);
    expect(sheet.getByText("V1 is not free. Choose a free table.")).toBeVisible();
  });

  it("says so when there is none, and shows one that becomes free", async () => {
    const { user, nowFree, queryClient } = show("desk", [anyTable()], []);
    const sheet = await openSheet(user);
    expect(sheet.getByText(/^No table in Lounge is free now/)).toBeVisible();
    nowFree([freeTable("L2", { waiter: ABEL })]);
    await queryClient.invalidateQueries();
    expect(await sheet.findByRole("button", { name: /^L2/ })).toBeVisible();
  });

  it("says why when they can't be read, and reads them again", async () => {
    const { user } = show("waiter", [anyTable()], [freeTable("L2")]);
    const refused = http.get("*/api/v1/reservations/:id/tables", () =>
      refuse(403, "forbidden", "The lounge is switched off"),
    );
    server.use(refused);
    const sheet = await openSheet(user);
    expect(await sheet.findByText("The lounge is switched off")).toBeVisible();
    server.use(
      http.get("*/api/v1/reservations/:id/tables", () =>
        HttpResponse.json({ data: [freeTable("L2")] }),
      ),
    );
    await user.click(sheet.getByRole("button", { name: "Try again" }));
    expect(await sheet.findByRole("button", { name: /^L2/ })).toBeVisible();
  });

  it("are left without seating anyone when the sheet is closed", async () => {
    const { user, seated } = show("waiter", [anyTable()], [freeTable("L2")]);
    const sheet = await openSheet(user);
    await user.click(sheet.getByRole("button", { name: "Close" }));
    await sheetGone();
    expect(seated).toEqual([]);
    expect(within(row()).getByText("Booked")).toBeVisible();
  });
});

describe("A table that has no waiter", () => {
  it("admin says who serves it, and that waiter gets the bill", async () => {
    const { user, seated } = show("admin", [atV1()], [V1]);
    const sheet = await openSheet(user);
    const question = await sheet.findByLabelText("Who is serving this table?");
    // Only the waiters who still work here.
    expect(
      within(question)
        .getAllByRole("option")
        .map(({ textContent }) => textContent),
    ).toEqual(["Choose a waiter", "Abel Tesfaye", "Hana Girma"]);

    await user.click(sheet.getByRole("button", { name: "Seat at V1" }));
    expect(question).toHaveAccessibleDescription("Choose a waiter");
    expect(question).toHaveFocus();
    expect(seated).toEqual([]);

    await user.selectOptions(question, "Abel Tesfaye");
    await user.click(sheet.getByRole("button", { name: "Seat at V1" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/floor/bills/bill-1"));
    expect(seated.map(({ body }) => body)).toEqual([{ tableId: "table-V1", ownerId: ABEL.id }]);
  });

  it("says beside the question that the waiter can't be chosen", async () => {
    const { user } = show("admin", [atV1()], [V1]);
    server.use(refuseWaiter());
    const sheet = await openSheet(user);
    await user.selectOptions(
      await sheet.findByLabelText("Who is serving this table?"),
      "Abel Tesfaye",
    );
    await user.click(sheet.getByRole("button", { name: "Seat at V1" }));
    await waitFor(() =>
      expect(sheet.getByLabelText("Who is serving this table?")).toHaveAccessibleDescription(
        ON_SHIFT,
      ),
    );
    expect(sheet.queryByText("Some fields are not valid")).not.toBeInTheDocument();
  });

  it("front desk is told so, and chooses another table, marked beforehand", async () => {
    const { user, seated } = show(
      "desk",
      [atV1()],
      [V1, freeTable("L2"), freeTable("L3", { waiter: ABEL })],
    );
    const sheet = await openSheet(user);
    expect(sheet.getByText(/^V1 has no waiter, and its bill needs one/)).toBeVisible();
    await user.click(sheet.getByRole("button", { name: "Another table" }));
    expect(sheet.getByRole("button", { name: /^V1/ })).toHaveTextContent("Needs a waiter");
    expect(sheet.getByRole("button", { name: /^L3/ })).not.toHaveTextContent("Needs a waiter");

    await user.click(sheet.getByRole("button", { name: /^L2/ }));
    expect(sheet.getByText(/^L2 has no waiter/)).toBeVisible();
    expect(seated).toEqual([]);

    await user.click(sheet.getByRole("button", { name: "Another table" }));
    await user.click(sheet.getByRole("button", { name: /^L3/ }));
    expect(await screen.findByText("Saba is seated at L3.")).toBeVisible();
    await sheetGone();
    expect(seated.map(({ body }) => body)).toEqual([{ tableId: "table-L3" }]);
  });

  it("front desk can seat there once admin has given it a waiter", async () => {
    const { user, nowFree } = show("desk", [atV1()], [V1]);
    const sheet = await openSheet(user);
    nowFree([{ ...V1, waiter: ABEL }]);
    await user.click(sheet.getByRole("button", { name: "Check again" }));
    await user.click(await sheet.findByRole("button", { name: /^V1.*Abel Tesfaye/ }));
    expect(await screen.findByText("Saba is seated at V1.")).toBeVisible();
  });
});

describe("Refusals", () => {
  const big = () => due("Saba", 30, { ...atTable("V1"), partySize: 6 });

  it("asks before a party sits at a table too small for it, then seats them", async () => {
    const { user, seated } = show("waiter", [big()], [{ ...V1, overCapacity: true }]);
    const sheet = await openSheet(user);
    expect(sheet.getByText("V1 seats 4. Seat 6 there anyway?")).toBeVisible();
    await user.click(sheet.getByRole("button", { name: "Seat them anyway" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/floor/bills/bill-1"));
    expect(seated.map(({ body }) => body)).toEqual([
      { tableId: "table-V1" },
      { tableId: "table-V1", confirmOverCapacity: true },
    ]);
    expect(seated[0]!.key).not.toBe(seated[1]!.key);
  });

  it("keeps the chosen waiter when the party is confirmed", async () => {
    const { user, seated } = show("admin", [big()], [{ ...V1, overCapacity: true }]);
    const sheet = await openSheet(user);
    await user.selectOptions(
      await sheet.findByLabelText("Who is serving this table?"),
      "Abel Tesfaye",
    );
    await user.click(sheet.getByRole("button", { name: "Seat at V1" }));
    await user.click(await sheet.findByRole("button", { name: "Seat them anyway" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(seated.at(-1)!.body).toEqual({
      tableId: "table-V1",
      ownerId: ABEL.id,
      confirmOverCapacity: true,
    });
  });

  it("offers another table instead of a tight one", async () => {
    const { user, seated } = show(
      "waiter",
      [big()],
      [{ ...V1, overCapacity: true }, freeTable("L3", { seats: 8 })],
    );
    const sheet = await openSheet(user);
    await user.click(sheet.getByRole("button", { name: "Another table" }));
    await user.click(sheet.getByRole("button", { name: /^L3/ }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(seated.at(-1)!.body).toEqual({ tableId: "table-L3" });
  });

  it("names the clash, with no way to confirm it, and the tables that are free now", async () => {
    const { user, nowFree } = show("waiter", [anyTable()], [freeTable("L2"), freeTable("L3")]);
    const sheet = await openSheet(user);
    server.use(refuseNext("overlap", OVERLAP));
    nowFree([freeTable("L3")]);
    await user.click(sheet.getByRole("button", { name: /^L2/ }));
    expect(await sheet.findByText(OVERLAP)).toBeVisible();
    expect(sheet.queryByRole("button", { name: /^L2/ })).not.toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: /anyway/ })).not.toBeInTheDocument();
    expect(sheet.getByRole("button", { name: /^L3/ })).toBeVisible();
  });

  it("opens the free tables when the booked one was taken a moment ago", async () => {
    const { user, nowFree } = show("waiter", [atV1()], [V1, freeTable("L2")]);
    server.use(
      http.get(
        "*/api/v1/reservations/:id/tables",
        () => {
          nowFree([freeTable("L2")]);
          return HttpResponse.json({ data: [V1, freeTable("L2")] });
        },
        { once: true },
      ),
    );
    const sheet = await openSheet(user);
    expect(sheet.getByText(HAS_BILL)).toBeVisible();
    await waitFor(() =>
      expect(sheet.queryByRole("button", { name: /^V1/ })).not.toBeInTheDocument(),
    );
    expect(sheet.getByRole("button", { name: /^L2/ })).toBeVisible();
  });

  it("says that the day is not open, and can be sent again once it is", async () => {
    const { user } = show("desk", [atV1()], [{ ...V1, waiter: ABEL }]);
    server.use(refuseNext("day_not_open", DAY_NOT_OPEN));
    const sheet = await openSheet(user);
    expect(sheet.getByText(DAY_NOT_OPEN)).toBeVisible();
    await user.click(await sheet.findByRole("button", { name: /^V1/ }));
    expect(await screen.findByText("Saba is seated at V1.")).toBeVisible();
  });

  it("offers no table once the booking can't be seated any more", async () => {
    const { user } = show("waiter", [atV1()], [V1]);
    server.use(refuseNext("not_seatable_now", TOO_LATE));
    const sheet = await openSheet(user);
    expect(sheet.getByText(TOO_LATE)).toBeVisible();
    expect(sheet.queryByRole("button", { name: /^V1/ })).not.toBeInTheDocument();
  });

  it("says so when someone else has seated them meanwhile, also while the sheet is open", async () => {
    const { user, nowToday, queryClient } = show("waiter", [anyTable()], [freeTable("L2")]);
    const sheet = await openSheet(user);
    nowToday([{ ...anyTable(), status: "seated" }]);
    await queryClient.invalidateQueries();
    expect(
      await sheet.findByText(/^Saba is already seated, or the booking was closed/),
    ).toBeVisible();
    await user.click(sheet.getByRole("button", { name: "Close" }));
    await sheetGone();
    expect(screen.queryByRole("button", { name: "Seat Saba" })).not.toBeInTheDocument();
  });
});

describe("On another screen", () => {
  const seatOn = (props: Partial<Parameters<typeof SeatReservation>[0]>) => (
    <SeatReservation
      booking={atV1()}
      offered
      seater={ROLES.waiter}
      returnFocus={{ current: null }}
      onOutcome={vi.fn()}
      {...props}
    >
      Seat Saba
    </SeatReservation>
  );

  it("says when it begins and when it is over, and finishes though it is not offered any more", async () => {
    const api = createSeatingHandlers([atV1()], [V1]);
    server.use(...api.handlers);
    let answer = () => {};
    const asked = new Promise<void>((arrived) => {
      server.use(
        http.post("*/api/v1/reservations/:id/seat", async () => {
          arrived();
          await new Promise<void>((resolve) => (answer = resolve));
          return HttpResponse.json({ data: { ...atV1(), status: "seated", billId: "bill-1" } });
        }),
      );
    });
    const onBusy = vi.fn();
    const view = renderWithProviders(seatOn({ onBusy }));
    await userEvent.setup().click(screen.getByRole("button", { name: "Seat Saba" }));
    await asked;
    expect(onBusy.mock.calls).toEqual([[true]]);
    // The live update is here before the answer.
    view.rerender(seatOn({ onBusy, offered: false }));
    expect(screen.getByRole("button", { name: "Seating…" })).toBeVisible();
    answer();
    await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith("/floor/bills/bill-1"));
    // Also once more as it goes, which a screen must take.
    expect(onBusy).toHaveBeenLastCalledWith(false);
    expect(onBusy.mock.calls.filter(([busy]) => busy)).toHaveLength(1);
  });

  it("does nothing while something else is under way there", async () => {
    const api = createSeatingHandlers([atV1()], [V1]);
    server.use(...api.handlers);
    const onBusy = vi.fn();
    renderWithProviders(seatOn({ onBusy, waiting: true }));
    const button = screen.getByRole("button", { name: "Seat Saba" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    await userEvent.setup().click(button);
    expect(onBusy).not.toHaveBeenCalled();
    expect(api.seated).toEqual([]);
  });
});

describe("No answer", () => {
  it("is sent again under the same key, so there is one bill", async () => {
    const { user, seated } = show("waiter", [atV1()], [V1]);
    const lost: (string | null)[] = [];
    server.use(
      http.post(
        "*/api/v1/reservations/:id/seat",
        ({ request }) => {
          lost.push(request.headers.get("idempotency-key"));
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    const sheet = await openSheet(user);
    expect(sheet.getByText(/Can't reach the server/)).toBeVisible();
    await user.click(await sheet.findByRole("button", { name: /^V1/ }));
    await waitFor(() => expect(push).toHaveBeenCalledOnce());
    expect(lost).toEqual([expect.any(String)]);
    expect(seated.map(({ key }) => key)).toEqual(lost);
  });

  it("takes nobody to the bill once they have left the screen", async () => {
    const { user, unmount } = show("waiter", [atV1()], [V1]);
    let answer = () => {};
    const asked = new Promise<void>((arrived) => {
      server.use(
        http.post("*/api/v1/reservations/:id/seat", async () => {
          arrived();
          await new Promise<void>((resolve) => (answer = resolve));
          return HttpResponse.json({ data: { ...atV1(), status: "seated", billId: "bill-1" } });
        }),
      );
    });
    await tapSeat(user);
    await asked;
    unmount();
    answer();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(push).not.toHaveBeenCalled();
  });
});
