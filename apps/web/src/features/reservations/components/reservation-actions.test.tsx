import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { refuse, refuseFields } from "@/shared/testing/refusals";
import {
  atTable,
  booking,
  createReservationHandlers,
  HAS_ROUNDS,
  ME,
  NOT_BOOKED,
  NOT_SEATED,
  NOT_STARTED,
} from "../testing/reservations-api";
import { Reservations } from "./reservations.client";

const saba = booking("Saba", atTable("V1"));
const seated = booking("Saba", { ...atTable("V1"), status: "seated", billId: "bill-1" });

function show(today = [saba, booking("Rahel")], may = { mayClose: true, maySeat: true }) {
  const api = createReservationHandlers({ lists: { today } });
  server.use(...api.handlers);
  const { queryClient } = renderWithProviders(
    <Reservations
      staffId={ME.id}
      isWaiter={false}
      timeZone="Africa/Addis_Ababa"
      seater={{ unassigned: "nobody", opensBills: false }}
      {...may}
    />,
  );
  return { ...api, queryClient, user: userEvent.setup() };
}

const button = (name: string) => screen.findByRole("button", { name });
const row = (guestName: string) =>
  screen
    .getAllByRole("listitem", { hidden: true })
    .find((one) => one.textContent?.includes(guestName))!;

/** Opens "Close" for Saba, and returns the sheet. */
async function openClose(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await button("Close Saba"));
  return within(await screen.findByRole("dialog", { name: "Close this reservation?" }));
}

const sheetGone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

/** The next answer never comes; returns the keys it was sent under. */
function loseNext(action: string) {
  const lost: (string | null)[] = [];
  server.use(
    http.post(
      `*/api/v1/reservations/:id/${action}`,
      ({ request }) => {
        lost.push(request.headers.get("idempotency-key"));
        return HttpResponse.error();
      },
      { once: true },
    ),
  );
  return lost;
}

describe("Close", () => {
  it("cancels a booking with a note, and says so", async () => {
    const { user, received } = show();
    const sheet = await openClose(user);
    expect(sheet.getByText("Saba, V1, Wed 30 Dec at 20:00")).toBeVisible();
    await user.click(sheet.getByRole("radio", { name: "Cancelled" }));
    await user.type(sheet.getByRole("textbox", { name: "Note (optional)" }), "Called to cancel");
    await user.click(sheet.getByRole("button", { name: "Close reservation" }));

    expect(await screen.findByText("Saba: cancelled.")).toBeVisible();
    await sheetGone();
    expect(await within(row("Saba")).findByText("Cancelled")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Close Saba" })).not.toBeInTheDocument();
    expect(row("Saba")).toHaveFocus();
    // Nobody else's.
    expect(within(row("Rahel")).getByText("Booked")).toBeVisible();
    expect(received).toEqual([
      {
        id: saba.id,
        action: "cancel",
        body: { note: "Called to cancel" },
        key: expect.any(String),
      },
    ]);
  });

  it("cancels without a note", async () => {
    const { user, received } = show();
    const sheet = await openClose(user);
    await user.click(sheet.getByRole("radio", { name: "Cancelled" }));
    await user.click(sheet.getByRole("button", { name: "Close reservation" }));
    await sheetGone();
    expect(received).toMatchObject([{ action: "cancel", body: {} }]);
  });

  it("marks a no-show, which takes no note", async () => {
    const { user, received } = show();
    const sheet = await openClose(user);
    await user.click(sheet.getByRole("radio", { name: "No-show" }));
    expect(sheet.queryByRole("textbox")).not.toBeInTheDocument();
    await user.click(sheet.getByRole("button", { name: "Close reservation" }));

    expect(await screen.findByText("Saba: marked a no-show.")).toBeVisible();
    await sheetGone();
    expect(await within(row("Saba")).findByText("No-show")).toBeVisible();
    expect(received).toMatchObject([{ action: "no-show", key: expect.any(String) }]);
  });

  it("asks what happened before sending anything", async () => {
    const { user, received } = show();
    const sheet = await openClose(user);
    await user.click(sheet.getByRole("button", { name: "Close reservation" }));
    expect(sheet.getByText("Choose what happened")).toBeVisible();
    expect(sheet.getByRole("radio", { name: "Cancelled" })).toHaveFocus();
    expect(received).toEqual([]);
  });

  it("keeps the booking when asked to", async () => {
    const { user, received } = show();
    const sheet = await openClose(user);
    await user.click(sheet.getByRole("radio", { name: "Cancelled" }));
    await user.click(sheet.getByRole("button", { name: "Keep it" }));
    await sheetGone();
    expect(within(row("Saba")).getByText("Booked")).toBeVisible();
    expect(received).toEqual([]);
  });

  it("says in the API's words that it is too early for a no-show, until something else is chosen", async () => {
    const { user } = show();
    server.use(
      http.post("*/api/v1/reservations/:id/no-show", () =>
        refuse(409, "conflict", NOT_STARTED, { reason: "not_started" }),
      ),
    );
    const sheet = await openClose(user);
    await user.click(sheet.getByRole("radio", { name: "No-show" }));
    await user.click(sheet.getByRole("button", { name: "Close reservation" }));
    expect(await sheet.findByText(NOT_STARTED)).toBeVisible();
    await user.click(sheet.getByRole("radio", { name: "Cancelled" }));
    expect(sheet.queryByText(NOT_STARTED)).not.toBeInTheDocument();
  });

  it("says why when someone else has closed it meanwhile", async () => {
    const { user, elsewhere } = show();
    const sheet = await openClose(user);
    elsewhere("today", [booking("Saba", { ...atTable("V1"), status: "seated" })]);
    await user.click(sheet.getByRole("radio", { name: "Cancelled" }));
    await user.click(sheet.getByRole("button", { name: "Close reservation" }));
    expect(await sheet.findByText(NOT_BOOKED)).toBeVisible();

    await waitFor(() =>
      expect(sheet.getByRole("button", { name: "Keep it" })).toHaveAttribute(
        "aria-disabled",
        "false",
      ),
    );
    await user.click(sheet.getByRole("button", { name: "Keep it" }));
    await sheetGone();
    expect(within(row("Saba")).getByText("Seated")).toBeVisible();
    expect(screen.queryByText(NOT_BOOKED)).not.toBeInTheDocument();
  });

  it("shows what the API says about the note beside it", async () => {
    const { user } = show();
    server.use(
      http.post("*/api/v1/reservations/:id/cancel", () =>
        refuseFields(422, "validation", "Some fields are not valid", { note: "Too long" }),
      ),
    );
    const sheet = await openClose(user);
    await user.click(sheet.getByRole("radio", { name: "Cancelled" }));
    await user.click(sheet.getByRole("button", { name: "Close reservation" }));
    await waitFor(() => expect(sheet.getByRole("textbox")).toHaveAccessibleDescription("Too long"));
    expect(sheet.queryByText("Some fields are not valid")).not.toBeInTheDocument();
  });

  it("sends one that got no answer again under the same key, also after the sheet was closed", async () => {
    const { user, received } = show();
    const lost = loseNext("cancel");
    let sheet = await openClose(user);
    await user.click(sheet.getByRole("radio", { name: "Cancelled" }));
    await user.click(sheet.getByRole("button", { name: "Close reservation" }));
    expect(await sheet.findByText(/Can't reach the server/)).toBeVisible();
    await waitFor(() =>
      expect(sheet.getByRole("button", { name: "Keep it" })).toHaveAttribute(
        "aria-disabled",
        "false",
      ),
    );
    await user.click(sheet.getByRole("button", { name: "Keep it" }));
    await sheetGone();

    sheet = await openClose(user);
    expect(sheet.queryByText(/Can't reach the server/)).not.toBeInTheDocument();
    await user.click(sheet.getByRole("radio", { name: "Cancelled" }));
    await user.click(sheet.getByRole("button", { name: "Close reservation" }));
    await sheetGone();
    expect(lost).toEqual([expect.any(String)]);
    expect(received.map(({ key }) => key)).toEqual(lost);
  });

  it("forgets what it said once another view is opened", async () => {
    const { user } = show();
    const sheet = await openClose(user);
    await user.click(sheet.getByRole("radio", { name: "No-show" }));
    await user.click(sheet.getByRole("button", { name: "Close reservation" }));
    await sheetGone();
    expect(screen.getByText("Saba: marked a no-show.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: /^Past/ }));
    expect(screen.queryByText("Saba: marked a no-show.")).not.toBeInTheDocument();
  });
});

describe("Left without ordering", () => {
  it("finishes a seated reservation in one tap", async () => {
    const { user, received } = show([seated]);
    await user.click(await button("Left without ordering Saba"));
    expect(
      await screen.findByText("Saba: left without ordering. The table is free."),
    ).toBeVisible();
    expect(await within(row("Saba")).findByText("Finished")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Left without/ })).not.toBeInTheDocument();
    expect(row("Saba")).toHaveFocus();
    expect(received).toMatchObject([{ id: seated.id, action: "left", key: expect.any(String) }]);
  });

  it("says why when something was ordered, until the bill is paid", async () => {
    const { user, elsewhere, queryClient } = show([seated]);
    server.use(
      http.post("*/api/v1/reservations/:id/left", () =>
        refuse(409, "conflict", HAS_ROUNDS, { reason: "bill_has_rounds" }),
      ),
    );
    await user.click(await button("Left without ordering Saba"));
    expect(await within(row("Saba")).findByText(HAS_ROUNDS)).toBeVisible();
    expect(within(row("Saba")).getByText("Seated")).toBeVisible();

    elsewhere("today", [{ ...seated, status: "completed" }]);
    await queryClient.invalidateQueries();
    expect(await within(row("Saba")).findByText("Finished")).toBeVisible();
    expect(screen.queryByText(HAS_ROUNDS)).not.toBeInTheDocument();
  });

  it("says why when the party was no longer seated", async () => {
    const { user, elsewhere } = show([seated]);
    const left = await button("Left without ordering Saba");
    elsewhere("today", [{ ...seated, status: "completed" }]);
    await user.click(left);
    expect(await within(row("Saba")).findByText(NOT_SEATED)).toBeVisible();
    expect(await within(row("Saba")).findByText("Finished")).toBeVisible();
    expect(within(row("Saba")).getByText(NOT_SEATED)).toBeVisible();
  });

  it("is sent again under the same key when no answer came", async () => {
    const { user, received } = show([seated]);
    const lost = loseNext("left");
    await user.click(await button("Left without ordering Saba"));
    expect(await within(row("Saba")).findByText(/Can't reach the server/)).toBeVisible();
    await user.click(await button("Left without ordering Saba"));
    expect(await screen.findByText(/Saba: left without ordering/)).toBeVisible();
    expect(received.map(({ key }) => key)).toEqual(lost);
  });
});

describe("What each row offers", () => {
  const each = [
    saba,
    { ...seated, id: "reservation-seated", guestName: "Rahel" },
    booking("Done", { status: "completed" }),
    booking("Gone", { status: "cancelled" }),
    booking("Absent", { status: "no_show" }),
  ];
  const actions = () =>
    screen
      .queryAllByRole("button", { name: /^(Close|Left without ordering) / })
      .map((one) => one.textContent);

  it.each([
    ["who may do both", true, true, ["Close Saba", "Left without ordering Rahel"]],
    ["who may only book", true, false, ["Close Saba"]],
    ["who may only seat", false, true, ["Left without ordering Rahel"]],
    ["who may do neither", false, false, []],
  ])("to someone %s", async (_, mayClose, maySeat, offered) => {
    show(each, { mayClose, maySeat });
    expect(await screen.findAllByRole("listitem")).toHaveLength(5);
    expect(actions()).toEqual(offered);
  });
});
