import type { Reservation } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { refuse, refuseFields } from "@/shared/testing/refusals";
import {
  atTable,
  booking,
  createReservationHandlers,
  ME,
  OVER_CAPACITY,
  OVERLAP,
  SECTION_FULL,
} from "../testing/reservations-api";
import type { ReservationDraft } from "../view-models/reservation-form";
import { ReservationForm } from "./reservation-form.client";
import { Reservations } from "./reservations.client";

// The contract takes UUIDs only.
const V1 = "0198f000-0000-7000-8000-000000000001";
const L2 = "0198f000-0000-7000-8000-000000000002";
const LOUNGE = { id: "0198f000-0000-7000-8000-00000000000a", name: "Lounge" };
const PHONE = "+251911700800";

const at = (id: string, label: string): Partial<Reservation> => ({
  ...atTable(label),
  table: { id, label, seats: 4 },
  section: LOUNGE,
});
/** As the API sends it to someone who may see the phone, and to a waiter. */
const saba = booking("Saba", { ...at(V1, "V1"), phone: PHONE });
const { phone: _, ...sabaForWaiter } = saba;

const ADMIN = { isWaiter: false, seesTables: true };
const WAITER = { isWaiter: true, seesTables: true };
/** Front desk can't read the list of tables yet. */
const FRONT_DESK = { isWaiter: false, seesTables: false };

function show(may: typeof ADMIN, today: Reservation[] = []) {
  const api = createReservationHandlers({ lists: { today } });
  server.use(
    // Before the shared one, whose ids are not UUIDs.
    http.get("*/api/v1/floor", () => {
      api.reads.push("board");
      const table = { seats: 4, waiter: null, bill: null, call: null };
      return HttpResponse.json({
        data: {
          sections: [
            {
              ...LOUNGE,
              tables: [
                { ...table, id: V1, label: "V1", seats: 6 },
                { ...table, id: L2, label: "L2" },
              ],
            },
          ],
        },
      });
    }),
    ...api.handlers,
  );
  const { queryClient } = renderWithProviders(
    <Reservations
      staffId={ME.id}
      mayClose
      maySeat
      mayBook
      seater={{ unassigned: "nobody", opensBills: false }}
      timeZone="Africa/Addis_Ababa"
      {...may}
    />,
  );
  return { ...api, queryClient, user: userEvent.setup() };
}
type User = ReturnType<typeof userEvent.setup>;

const sheetGone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
const save = (name = "Save reservation") => screen.findByRole("button", { name });
const set = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function openNew(user: User) {
  await user.click(await screen.findByRole("button", { name: "New reservation" }));
  const sheet = within(await screen.findByRole("dialog", { name: "New reservation" }));
  await sheet.findByRole("option", { name: "V1, seats 6" });
  await sheet.findByRole("option", { name: "2 h", selected: true });
  return sheet;
}

/** Fills the form in as the spec's "Book a VIP table". */
async function fillIn(user: User, place = "V1, seats 6") {
  const sheet = await openNew(user);
  set("Guest name", "Saba");
  set("Phone", "0911 234 567");
  set("Date", "2027-01-08");
  set("Start time", "21:00");
  set("Length", "180");
  set("Guests", "6");
  await user.selectOptions(sheet.getByLabelText("Section or table"), place);
  return sheet;
}

const SENT = {
  guestName: "Saba",
  phone: "0911234567",
  partySize: 6,
  date: "2027-01-08",
  time: "21:00",
  minutes: 180,
  tableId: V1,
};

/** The next booking is refused once. */
const refuseNext = (answer: () => Response) =>
  server.use(http.post("*/api/v1/reservations", answer as never, { once: true }));
const conflict = (message: string, reason: string) => () =>
  refuse(409, "conflict", message, { reason });

describe("New reservation", () => {
  it.each([
    ["a waiter", WAITER],
    ["admin", ADMIN],
  ])("books a VIP table past midnight, for %s", async (_who, may) => {
    const { user, saved } = show(may);
    const sheet = await fillIn(user);
    expect(sheet.getByText("Until 00:00 the next day.")).toBeVisible();
    await user.click(await save());
    await sheetGone();
    expect(
      screen.getByText(/^Booked Saba: .*Fri 8 Jan, 21:00 to 00:00 the next day\.$/),
    ).toBeVisible();
    expect(saved).toEqual([{ id: null, body: SENT, key: expect.any(String) }]);
    expect(await screen.findByRole("listitem")).toHaveTextContent("Saba, 6 guests");
  });

  it("books any table in a section, for the venue's default length", async () => {
    const { user, saved } = show(WAITER);
    server.use(
      http.get("*/api/v1/lounge/settings", () =>
        HttpResponse.json({ data: { reservationDefaultMinutes: 90, version: 2 } }),
      ),
    );
    await user.click(await screen.findByRole("button", { name: "New reservation" }));
    await screen.findByRole("option", { name: "1 h 30 min", selected: true });
    await screen.findByRole("option", { name: "V1, seats 6" });
    set("Guest name", "Rahel");
    set("Phone", "0911234567");
    set("Date", "2027-01-08");
    set("Start time", "19:00");
    await user.selectOptions(screen.getByLabelText("Section or table"), "Any table in Lounge");
    await user.click(await save());
    await sheetGone();
    expect(saved[0]!.body).toMatchObject({ sectionId: LOUNGE.id, minutes: 90, partySize: 2 });
    expect(saved[0]!.body).not.toHaveProperty("tableId");
  });

  it("is not offered to someone who can't read the tables, and never asks for them", async () => {
    const { reads } = show(FRONT_DESK, [saba]);
    await screen.findByRole("button", { name: "Change Saba" });
    expect(screen.queryByRole("button", { name: "New reservation" })).not.toBeInTheDocument();
    expect(reads).not.toContain("board");
  });

  it("says what is missing before sending anything", async () => {
    const { user, saved } = show(ADMIN);
    const sheet = await openNew(user);
    await user.click(await save());
    expect(sheet.getByLabelText("Guest name")).toHaveAccessibleDescription(
      "Enter the guest's name",
    );
    expect(sheet.getByLabelText("Guest name")).toHaveFocus();
    expect(sheet.getByLabelText("Section or table")).toHaveAccessibleDescription(
      "Choose a table or a section",
    );
    expect(saved).toEqual([]);
  });

  it("puts what the server says of a field under it, and keeps what was typed", async () => {
    const { user } = show(ADMIN);
    const sheet = await fillIn(user);
    refuseNext(() =>
      refuseFields(422, "validation", "Some fields are not valid", {
        time: "The start is more than 30 minutes ago",
        tableId: "No such table",
      }),
    );
    await user.click(await save());
    await waitFor(() =>
      expect(sheet.getByLabelText("Start time")).toHaveAccessibleDescription(
        "The start is more than 30 minutes ago",
      ),
    );
    expect(sheet.getByLabelText("Section or table")).toHaveAccessibleDescription("No such table");
    expect(sheet.queryByText("Some fields are not valid")).not.toBeInTheDocument();
    expect(sheet.getByLabelText("Guest name")).toHaveValue("Saba");
  });

  it("shows an overlap with no way to confirm it, until the time is changed", async () => {
    const { user, saved } = show(ADMIN);
    const sheet = await fillIn(user);
    refuseNext(conflict(OVERLAP, "overlap"));
    await user.click(await save());
    expect(await sheet.findByText(OVERLAP)).toBeVisible();
    expect(sheet.queryByRole("button", { name: "Save anyway" })).not.toBeInTheDocument();
    expect(sheet.getByLabelText("Guest name")).toHaveValue("Saba");

    await waitFor(async () => expect(await save()).toHaveAttribute("aria-disabled", "false"));
    set("Start time", "18:00");
    await waitFor(() => expect(sheet.queryByText(OVERLAP)).not.toBeInTheDocument());
    await user.click(await save());
    await sheetGone();
    expect(saved).toMatchObject([{ body: { time: "18:00", tableId: V1 } }]);
  });

  it.each([
    ["too many guests", OVER_CAPACITY, "over_capacity", "confirmOverCapacity"],
    ["a full section", SECTION_FULL, "section_full", "confirmSectionFull"],
  ])("asks about %s, and sends the same again once confirmed", async (_what, says, why, flag) => {
    const { user, saved } = show(WAITER);
    const sheet = await fillIn(user);
    refuseNext(conflict(says, why));
    await user.click(await save());
    expect(await sheet.findByText(says)).toBeVisible();
    expect(saved).toEqual([]);

    const anyway = await save("Save anyway");
    await waitFor(() => expect(anyway).toHaveAttribute("aria-disabled", "false"));
    await user.click(anyway);
    await sheetGone();
    expect(saved.map(({ body }) => body)).toEqual([{ ...SENT, [flag]: true }]);
  });

  it("drops the confirmation once the form is edited", async () => {
    const { user, saved } = show(ADMIN);
    const sheet = await fillIn(user);
    refuseNext(conflict(OVER_CAPACITY, "over_capacity"));
    await user.click(await save());
    await waitFor(async () =>
      expect(await save("Save anyway")).toHaveAttribute("aria-disabled", "false"),
    );
    set("Guests", "8");
    await waitFor(() => expect(sheet.queryByText(OVER_CAPACITY)).not.toBeInTheDocument());
    await user.click(await save());
    await sheetGone();
    expect(saved.map(({ body }) => body)).toEqual([{ ...SENT, partySize: 8 }]);
  });

  it("sends only the very same again, under the same key, when no answer came", async () => {
    const { user, saved } = show(ADMIN);
    const sheet = await fillIn(user);
    const lost: (string | null)[] = [];
    server.use(
      http.post(
        "*/api/v1/reservations",
        ({ request }) => {
          lost.push(request.headers.get("idempotency-key"));
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await user.click(await save());
    const again = await save("Try again");
    expect(sheet.getByText(/it may have gone through/)).toBeVisible();
    set("Guest name", "Somebody else");
    expect(sheet.getByLabelText("Guest name")).toHaveValue("Saba");
    await waitFor(() => expect(again).toHaveAttribute("aria-disabled", "false"));
    await user.click(again);
    await sheetGone();
    expect(saved).toEqual([{ id: null, body: SENT, key: lost[0] }]);
  });

  it("says when the tables can't be read", async () => {
    const { user } = show(ADMIN);
    server.use(http.get("*/api/v1/floor", () => refuse(403, "forbidden", "Not allowed")));
    await user.click(await screen.findByRole("button", { name: "New reservation" }));
    expect(await screen.findByText(/Couldn't read the tables/)).toBeVisible();
  });
});

async function openChange(user: User) {
  await user.click(await screen.findByRole("button", { name: "Change Saba" }));
  return within(await screen.findByRole("dialog", { name: "Change the reservation" }));
}

describe("Change", () => {
  it("sends the whole booking with its version, for admin", async () => {
    const { user, saved } = show(ADMIN, [saba]);
    const sheet = await openChange(user);
    expect(sheet.getByLabelText("Phone")).toHaveValue(PHONE);
    expect(sheet.getByLabelText("Date")).toHaveValue("2026-12-30");
    expect(sheet.getByLabelText("Start time")).toHaveValue("20:00");
    await sheet.findByRole("option", { name: "L2, seats 4" });
    await user.selectOptions(sheet.getByLabelText("Section or table"), "L2, seats 4");
    set("Guests", "3");
    await user.click(await save("Save changes"));
    await sheetGone();
    expect(screen.getByText(/^Changed Saba: /)).toBeVisible();
    expect(saved).toEqual([
      {
        id: saba.id,
        body: {
          guestName: "Saba",
          phone: PHONE,
          partySize: 3,
          date: "2026-12-30",
          time: "20:00",
          minutes: 120,
          tableId: L2,
          version: 0,
        },
        key: null,
      },
    ]);
  });

  it("keeps the place for front desk, who can't read the tables, and changes the rest", async () => {
    const { user, saved, reads } = show(FRONT_DESK, [saba]);
    const sheet = await openChange(user);
    expect(sheet.getByText("V1, Lounge")).toBeVisible();
    expect(sheet.queryByLabelText("Section or table")).not.toBeInTheDocument();
    set("Start time", "21:00");
    await user.click(await save("Save changes"));
    await sheetGone();
    expect(saved).toMatchObject([{ body: { tableId: V1, time: "21:00", phone: PHONE } }]);
    expect(reads).not.toContain("board");
  });

  it("is not offered to a waiter, who would overwrite a phone they can't see", async () => {
    show(WAITER, [sabaForWaiter]);
    await screen.findByRole("button", { name: "Close Saba" });
    expect(screen.queryByRole("button", { name: "Change Saba" })).not.toBeInTheDocument();
  });

  it("is only for a booked one", async () => {
    show(ADMIN, [{ ...saba, status: "seated" }]);
    await screen.findByRole("button", { name: "Left without ordering Saba" });
    expect(screen.queryByRole("button", { name: "Change Saba" })).not.toBeInTheDocument();
  });

  it("sends nothing when nothing was changed", async () => {
    const { user, saved } = show(ADMIN, [saba]);
    await openChange(user);
    await user.click(await save("Save changes"));
    await sheetGone();
    expect(saved).toEqual([]);
  });

  it("does not overwrite someone else's change: it says so and shows how it is now", async () => {
    const { user, elsewhere, saved } = show(ADMIN, [saba]);
    const sheet = await openChange(user);
    elsewhere("today", [{ ...saba, partySize: 9, version: 1 }]);
    set("Guests", "3");
    await user.click(await save("Save changes"));
    expect(await sheet.findByText(/was changed meanwhile/)).toBeVisible();
    await waitFor(() => expect(sheet.getByLabelText("Guests")).toHaveValue("9"));

    await waitFor(async () =>
      expect(await save("Save changes")).toHaveAttribute("aria-disabled", "false"),
    );
    set("Guests", "3");
    await user.click(await save("Save changes"));
    await sheetGone();
    expect(saved.map(({ body }) => body["version"])).toEqual([0, 1]);
  });

  it("keeps the version it started from when a live update comes while typing", async () => {
    const { user, elsewhere, saved, queryClient } = show(ADMIN, [saba]);
    const sheet = await openChange(user);
    set("Guests", "3");
    elsewhere("today", [{ ...saba, partySize: 9, version: 1 }]);
    await queryClient.invalidateQueries();
    expect(sheet.getByLabelText("Guests")).toHaveValue("3");
    await user.click(await save("Save changes"));
    expect(await sheet.findByText(/was changed meanwhile/)).toBeVisible();
    expect(saved).toMatchObject([{ body: { version: 0 } }]);
  });

  it("never leaves out a field set back to what it was, when someone else changed it", async () => {
    const { user, elsewhere, saved, queryClient } = show(ADMIN, [saba]);
    const sheet = await openChange(user);
    set("Guests", "3");
    elsewhere("today", [{ ...saba, partySize: 9, version: 1 }]);
    await queryClient.invalidateQueries();
    set("Guests", "4");
    await user.click(await save("Save changes"));
    expect(await sheet.findByText(/was changed meanwhile/)).toBeVisible();
    expect(saved).toMatchObject([{ body: { partySize: 4, version: 0 } }]);
    expect(screen.queryByText(/^Changed Saba/)).not.toBeInTheDocument();
  });

  it("says when it was seated, or moved to another day, meanwhile", async () => {
    const { user, elsewhere, queryClient } = show(ADMIN, [saba]);
    const sheet = await openChange(user);
    elsewhere("today", [{ ...saba, status: "seated" }]);
    await queryClient.invalidateQueries();
    expect(await sheet.findByText(/now marked “Seated”/)).toBeVisible();
    elsewhere("today", []);
    await queryClient.invalidateQueries();
    expect(await sheet.findByText(/no longer in this list/)).toBeVisible();
  });

  it("knows that a change whose answer was lost has gone through", async () => {
    const { user, elsewhere, saved } = show(ADMIN, [saba]);
    await openChange(user);
    set("Guests", "3");
    server.use(
      http.patch(
        "*/api/v1/reservations/:id",
        () => {
          elsewhere("today", [{ ...saba, partySize: 3, version: 1 }]);
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await user.click(await save("Save changes"));
    expect(await screen.findByText(/Can't reach the server/)).toBeVisible();
    await waitFor(async () =>
      expect(await save("Save changes")).toHaveAttribute("aria-disabled", "false"),
    );
    await user.click(await save("Save changes"));
    await sheetGone();
    expect(screen.getByText(/^Changed Saba: /)).toBeVisible();
    expect(saved).toEqual([]);
  });
});

it("can start filled in and be saved somewhere else, as the website's requests will", async () => {
  const send = vi.fn();
  const start: ReservationDraft = {
    guestName: "Rahel",
    phone: PHONE,
    partySize: "4",
    date: "2027-01-08",
    time: "19:00",
    minutes: 120,
    place: null,
    note: "Birthday",
  };
  function FromRequest() {
    const [draft, setDraft] = useState(start);
    return (
      <ReservationForm
        label="Make reservation"
        submitLabel="Save and confirm"
        draft={draft}
        onChange={setDraft}
        places={{ sections: [{ ...LOUNGE, tables: [] }], failed: false }}
        defaultMinutes={null}
        saving={{ send, clear: vi.fn(), pending: false, error: null, unanswered: false }}
        onClose={vi.fn()}
      />
    );
  }
  renderWithProviders(<FromRequest />);
  const user = userEvent.setup();
  expect(screen.getByLabelText("Guest name")).toHaveValue("Rahel");
  await user.selectOptions(screen.getByLabelText("Section or table"), "Any table in Lounge");
  await user.click(screen.getByRole("button", { name: "Save and confirm" }));
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({ guestName: "Rahel", note: "Birthday", sectionId: LOUNGE.id }),
  );
});
