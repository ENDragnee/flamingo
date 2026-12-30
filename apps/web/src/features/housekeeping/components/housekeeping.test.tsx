import {
  getHousekeepingBoardQueryKey,
  type HousekeepingBoard,
  type HousekeepingRoom,
} from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { createHousekeepingApi, DELUXE, roomOf } from "../testing/housekeeping-api";
import { Housekeeping } from "./housekeeping.client";

async function show(rooms: HousekeepingRoom[], waiting?: HousekeepingBoard["waiting"]) {
  const api = createHousekeepingApi(rooms, waiting);
  server.use(...api.handlers);
  const { queryClient } = renderWithProviders(<Housekeeping />);
  await waitFor(() => expect(document.querySelector(".animate-pulse")).toBeNull());
  return {
    ...api,
    user: userEvent.setup(),
    /** What the staff frame's listener does on a signal. */
    signal: () =>
      act(() => queryClient.invalidateQueries({ queryKey: getHousekeepingBoardQueryKey() })),
  };
}

const group = (name: string) => within(screen.getByRole("region", { name }));
const button = (name: string) => screen.getByRole("button", { name });
const sheet = () => within(screen.getByRole("dialog"));

describe("the board", () => {
  it("shows the groups in the API's order, each room with its details", async () => {
    await show([
      roomOf("104", { arrivalToday: true }),
      roomOf("103", { lastChange: { at: new Date().toISOString(), by: "Hana" } }),
      roomOf("205", { status: "out_of_order", floor: 2, outOfOrderNote: "Plumbing: no water" }),
      roomOf("301", { status: "occupied" }),
    ]);
    expect(screen.getAllByRole("heading", { level: 2 }).map((one) => one.textContent)).toEqual([
      "Needs cleaning",
      "Cleaning",
      "Clean and ready",
      "Out of order",
      "Occupied",
    ]);
    const [first, second] = group("Needs cleaning").getAllByRole("article");
    expect(first).toHaveAccessibleName("Room 104");
    expect(first).toHaveTextContent("Arrival today");
    expect(second).toHaveTextContent("Deluxe Double, floor 1");
    expect(second).toHaveTextContent("Changed by Hana, just now");
    expect(second).not.toHaveTextContent("Arrival today");
    expect(group("Out of order").getByRole("article")).toHaveTextContent("Plumbing: no water");
    expect(group("Cleaning").getByText("No room is being cleaned.")).toBeVisible();
  });

  it("offers each room only its own steps, and an occupied one none", async () => {
    await show([
      roomOf("101"),
      roomOf("102", { status: "cleaning" }),
      roomOf("103", { status: "ready" }),
      roomOf("104", { status: "out_of_order", outOfOrderNote: "Broken window" }),
      roomOf("105", { status: "occupied" }),
    ]);
    expect(screen.getAllByRole("button").map((one) => one.textContent)).toEqual([
      "Start cleaning 101",
      "Report a problem 101",
      "Room is clean 102",
      "Report a problem 102",
      "Report a problem 103",
      "Fixed, back in service 104",
    ]);
  });

  it("says how many arrivals have no room yet", async () => {
    await show([roomOf("104")], [{ roomType: DELUXE, count: 2 }]);
    expect(screen.getByText("2 Deluxe Double arrivals waiting for a room")).toBeVisible();
  });

  it("says when there are no rooms, and when they cannot be loaded", async () => {
    await show([]);
    expect(screen.getByText(/No rooms yet/)).toBeVisible();
    server.use(
      http.get("*/api/v1/inn/housekeeping", () => HttpResponse.json(null, { status: 500 })),
    );
    renderWithProviders(<Housekeeping />);
    expect(await screen.findByText(/Couldn't load the rooms/)).toHaveRole("alert");
  });
});

describe("the steps", () => {
  it("cleans a room in two taps, each with the version read", async () => {
    const { user, sent } = await show([roomOf("104")]);
    await user.click(button("Start cleaning 104"));
    expect(await group("Cleaning").findByRole("article")).toHaveTextContent("Started by Hana");
    expect(group("Needs cleaning").getByText("Room 104: cleaning started.")).toBeVisible();

    await user.click(button("Room is clean 104"));
    expect(await group("Clean and ready").findByRole("article")).toHaveTextContent(
      "Cleaned by Hana, just now",
    );
    expect(group("Cleaning").getByText("Room 104 is clean and ready.")).toBeVisible();
    expect(sent).toEqual([
      { id: "room-104", body: { to: "cleaning", version: 3 } },
      { id: "room-104", body: { to: "ready", version: 4 } },
    ]);
  });

  it("puts a fixed room back, without its note", async () => {
    const { user, sent } = await show([
      roomOf("205", { status: "out_of_order", outOfOrderNote: "Plumbing: no water" }),
    ]);
    await user.click(button("Fixed, back in service 205"));
    const card = await group("Needs cleaning").findByRole("article");
    expect(card).not.toHaveTextContent("Plumbing");
    expect(sent[0]?.body).toEqual({ to: "dirty", version: 3 });
  });

  it("says the room was changed meanwhile, and shows it as it is now", async () => {
    const { user, elsewhere } = await show([roomOf("104")]);
    elsewhere("room-104", { status: "cleaning" });
    await user.click(button("Start cleaning 104"));
    expect(await group("Cleaning").findByRole("article")).toBeVisible();
    expect(screen.getByText(/Room 104 was changed meanwhile/)).toHaveRole("alert");
  });

  it("says when it is not the room's next step, and shows it as it is now", async () => {
    const { user, elsewhere } = await show([roomOf("104")]);
    elsewhere("room-104", { status: "ready", version: 3 });
    await user.click(button("Start cleaning 104"));
    expect(await group("Clean and ready").findByRole("article")).toBeVisible();
    expect(screen.getByText(/not the next step for room 104/)).toHaveRole("alert");
  });

  it("keeps a step that got no answer on the card, to try again", async () => {
    const { user } = await show([roomOf("104")]);
    server.use(
      http.post("*/api/v1/inn/rooms/:id/status", () => HttpResponse.error(), { once: true }),
    );
    await user.click(button("Start cleaning 104"));
    const card = within(group("Needs cleaning").getByRole("article"));
    expect(await card.findByText(/Can't reach the server/)).toBeVisible();
    await user.click(button("Start cleaning 104"));
    expect(await group("Cleaning").findByRole("article")).toBeVisible();
  });

  it("stays pending until the board is read again, so a second tap sends nothing", async () => {
    const { user, sent } = await show([roomOf("104")]);
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    // Holds the next read, then leaves it to the handler above.
    server.use(http.get("*/api/v1/inn/housekeeping", () => held));
    const start = button("Start cleaning 104");
    await user.click(start);
    expect(await screen.findByText("Room 104: cleaning started.")).toBeVisible();
    expect(start).toHaveAttribute("aria-disabled", "true");
    await user.click(start);
    answer();
    expect(await group("Cleaning").findByRole("article")).toBeVisible();
    expect(sent).toHaveLength(1);
  });
});

describe("reporting a problem", () => {
  it("takes the room out of order with the kind and the details", async () => {
    const { user, sent } = await show([roomOf("201", { status: "ready" })]);
    await user.click(button("Report a problem 201"));
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Report a problem, room 201");
    await user.click(sheet().getByRole("radio", { name: "Plumbing" }));
    await user.type(sheet().getByLabelText("Details"), "shower is leaking");
    await user.click(sheet().getByRole("button", { name: "Mark out of order" }));

    expect(await group("Out of order").findByRole("article")).toHaveTextContent(
      "Plumbing: shower is leaking",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(group("Clean and ready").getByText("Room 201 is out of order.")).toBeVisible();
    // Its button is gone, so focus goes to the group it was in.
    expect(screen.getByRole("heading", { name: "Clean and ready" })).toHaveFocus();
    expect(sent).toEqual([
      {
        id: "room-201",
        body: { to: "out_of_order", note: "Plumbing: shower is leaking", version: 3 },
      },
    ]);
  });

  it("asks for what is missing at its field, and sends nothing", async () => {
    const { user, sent } = await show([roomOf("104")]);
    await user.click(button("Report a problem 104"));
    await user.click(sheet().getByRole("button", { name: "Mark out of order" }));
    expect(sheet().getByRole("group", { name: "What is wrong?" })).toHaveAccessibleDescription(
      "Choose the kind of problem",
    );
    await user.click(sheet().getByRole("radio", { name: "Other" }));
    await user.click(sheet().getByRole("button", { name: "Mark out of order" }));
    const details = sheet().getByLabelText("Details");
    expect(details).toHaveAccessibleDescription("Say what is wrong");
    expect(details).toHaveFocus();
    expect(sent).toEqual([]);

    await user.click(sheet().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(button("Report a problem 104")).toHaveFocus());
  });

  it("keeps what was typed when the room moves on, and reports it as it is now", async () => {
    const { user, sent, elsewhere, signal } = await show([roomOf("104")]);
    await user.click(button("Report a problem 104"));
    await user.click(sheet().getByRole("radio", { name: "Electrical" }));
    await user.type(sheet().getByLabelText("Details"), "no light");
    elsewhere("room-104", { status: "cleaning" });
    await signal();
    await user.click(sheet().getByRole("button", { name: "Mark out of order" }));
    expect(await screen.findByText("Electrical: no light")).toBeVisible();
    expect(sent[0]?.body.version).toBe(4);
  });

  it("can be sent again after a lost race", async () => {
    const { user, sent, elsewhere } = await show([roomOf("104")]);
    await user.click(button("Report a problem 104"));
    await user.click(sheet().getByRole("radio", { name: "Other" }));
    await user.type(sheet().getByLabelText("Details"), "Broken window");
    elsewhere("room-104", { status: "cleaning" });
    await user.click(sheet().getByRole("button", { name: "Mark out of order" }));
    expect(await sheet().findByText(/so it was not reported/)).toHaveRole("alert");
    await user.click(sheet().getByRole("button", { name: "Mark out of order" }));
    expect(await screen.findByText("Broken window")).toBeVisible();
    expect(sent.map(({ body }) => body.version)).toEqual([3, 4]);
  });

  it("says so when a guest was checked in meanwhile", async () => {
    const { user, elsewhere } = await show([roomOf("104", { status: "ready" })]);
    await user.click(button("Report a problem 104"));
    await user.click(sheet().getByRole("radio", { name: "Other" }));
    await user.type(sheet().getByLabelText("Details"), "Broken window");
    elsewhere("room-104", { status: "occupied", version: 3 });
    await user.click(sheet().getByRole("button", { name: "Mark out of order" }));
    expect(await sheet().findByText(/Room 104 is occupied now/)).toHaveRole("alert");
    await waitFor(() =>
      expect(sheet().queryByRole("button", { name: "Mark out of order" })).toBeNull(),
    );
    await user.click(sheet().getByRole("button", { name: "Close" }));
    expect(group("Occupied").getByRole("article")).toHaveAccessibleName("Room 104");
  });
});
