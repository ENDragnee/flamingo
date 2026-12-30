import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { BOOKING, createRoomsApi, roomOf, TWIN, typeOf, type InnState } from "../testing/rooms-api";
import { RoomsAdmin } from "./rooms-admin.client";

async function show(over: Partial<InnState> = {}) {
  const api = createRoomsApi(over);
  server.use(...api.handlers);
  renderWithProviders(<RoomsAdmin />);
  await screen.findByRole("heading", { name: "Room types" });
  return { ...api, user: userEvent.setup() };
}

const table = (name: string) => within(screen.getByRole("table", { name }));
const typeRow = (name: string) => table("Room types").getByText(name).closest("tr")!;
const roomRow = (number: string) => table("Rooms").getByText(number).closest("tr")!;
const button = (name: string) => screen.getByRole("button", { name });
const panel = (name: string) => within(screen.getByRole("region", { name }));

describe("RoomsAdmin", () => {
  it("lists the types with their rates and rooms, and the rooms with their status", async () => {
    await show();
    expect(within(typeRow("Twin")).getByText("2,800.50 ETB")).toBeVisible();
    expect(typeRow("Twin")).toHaveTextContent("Up to 2 guests, 1 room");
    expect(roomRow("104")).toHaveTextContent("Ready");
    expect(roomRow("201")).toHaveTextContent("Out of order");
    expect(roomRow("201")).toHaveTextContent("Broken shower");
  });

  it("asks for a room type before any room can be added", async () => {
    const { user } = await show({ types: [], rooms: [] });
    expect(button("Add room")).toBeDisabled();
    expect(button("Add room")).toHaveAccessibleDescription(
      "Every room has a type, so add a room type first.",
    );
    await user.click(button("Add room type"));
    const add = panel("Add a room type");
    await user.type(add.getByLabelText("Name"), "Suite");
    await user.type(add.getByLabelText("Most guests"), "4");
    await user.type(add.getByLabelText("Rate per night (ETB)"), "5200");
    await user.click(add.getByRole("button", { name: "Add room type" }));
    expect(await add.findByText("Added Suite.")).toBeVisible();
    expect(button("Add room")).toBeEnabled();
  });

  it("says so when the rooms cannot be loaded", async () => {
    createRoomsApi();
    server.use(
      http.get("*/api/v1/inn/room-types", () => HttpResponse.json({ data: [] })),
      http.get("*/api/v1/inn/rooms", () => HttpResponse.json(null, { status: 500 })),
    );
    renderWithProviders(<RoomsAdmin />);
    expect(await screen.findByText(/Couldn't load the rooms/)).toHaveRole("alert");
  });
});

describe("room types", () => {
  it("adds one, which rooms can then have", async () => {
    const { user, sent } = await show();
    await user.click(button("Add room type"));
    const add = panel("Add a room type");
    await user.type(add.getByLabelText("Name"), "Suite");
    await user.type(add.getByLabelText("Most guests"), "4");
    await user.type(add.getByLabelText("Rate per night (ETB)"), "5,200");
    await user.click(add.getByRole("button", { name: "Add room type" }));
    expect(await add.findByText("Added Suite.")).toBeVisible();
    expect(add.getByLabelText("Name")).toHaveValue("");
    expect(sent).toEqual([
      { method: "POST", body: { name: "Suite", maxGuests: 4, nightlyRate: 520_000 } },
    ]);
    expect(typeRow("Suite")).toHaveTextContent("5,200.00 ETB");
    await user.click(button("Add room"));
    expect(
      within(panel("Add a room").getByLabelText("Room type")).getByRole("option", {
        name: "Suite",
      }),
    ).toBeInTheDocument();
  });

  it("puts a name already used, and a rate of 0, at their fields", async () => {
    const { user, sent } = await show();
    await user.click(button("Add room type"));
    const add = panel("Add a room type");
    const rate = add.getByLabelText("Rate per night (ETB)");
    await user.type(add.getByLabelText("Name"), "deluxe double");
    await user.type(add.getByLabelText("Most guests"), "2");
    await user.type(rate, "0");
    await user.click(add.getByRole("button", { name: "Add room type" }));
    expect(rate).toHaveAccessibleDescription("Enter a rate of at least 1 ETB");
    expect(sent).toEqual([]);
    await user.clear(rate);
    await user.type(rate, "3500");
    await user.click(add.getByRole("button", { name: "Add room type" }));
    await waitFor(() =>
      expect(add.getByLabelText("Name")).toHaveAccessibleDescription(
        "Another room type has this name",
      ),
    );
  });

  it("changes a rate with the version read, and says which nights it is for", async () => {
    const { user, sent } = await show();
    await user.click(button("Edit Deluxe Double"));
    const edit = panel("Edit room type Deluxe Double");
    const rate = edit.getByLabelText("Rate per night (ETB)");
    expect(rate).toHaveAccessibleDescription(/applies to the nights charged from now on/);
    expect(edit.getByRole("button", { name: "Save room type" })).toBeDisabled();
    await user.clear(rate);
    await user.type(rate, "3800");
    await user.click(edit.getByRole("button", { name: "Save room type" }));
    expect(await edit.findByText("Saved")).toBeVisible();
    expect(sent).toEqual([
      {
        method: "PATCH",
        body: {
          name: "Deluxe Double",
          maxGuests: 2,
          nightlyRate: 380_000,
          description: "Balcony",
          version: 4,
        },
      },
    ]);
    expect(typeRow("Deluxe Double")).toHaveTextContent("3,800.00 ETB");
  });

  it("says the type changed meanwhile, shows it as it is now, then saves on top", async () => {
    const { user, state, sent } = await show();
    await user.click(button("Edit Deluxe Double"));
    const edit = panel("Edit room type Deluxe Double");
    const rate = edit.getByLabelText("Rate per night (ETB)");
    await user.clear(rate);
    await user.type(rate, "3800");
    state.types = [typeOf({ nightlyRate: 400_000, version: 5 }), TWIN];
    await user.click(edit.getByRole("button", { name: "Save room type" }));
    expect(await edit.findByText(/changed this room type meanwhile/)).toHaveRole("alert");
    await waitFor(() => expect(rate).toHaveValue("4000"));
    await user.clear(rate);
    await user.type(rate, "3800");
    await user.click(edit.getByRole("button", { name: "Save room type" }));
    expect(await edit.findByText("Saved")).toBeVisible();
    expect(sent.at(-1)?.body).toMatchObject({ nightlyRate: 380_000, version: 5 });
  });
});

describe("rooms", () => {
  it("adds one, and keeps the floor and type for the next", async () => {
    const { user, sent } = await show();
    await user.click(button("Add room"));
    const add = panel("Add a room");
    await user.type(add.getByLabelText("Room number"), "106");
    await user.type(add.getByLabelText("Floor"), "1");
    await user.selectOptions(add.getByLabelText("Room type"), "Twin");
    await user.click(add.getByRole("button", { name: "Add room" }));
    expect(await add.findByText("Added room 106.")).toBeVisible();
    expect(sent[0]?.body).toEqual({ number: "106", floor: 1, roomTypeId: TWIN.id });
    expect(roomRow("106")).toHaveTextContent("Ready");
    expect(typeRow("Twin")).toHaveTextContent("2 rooms");
    expect(add.getByLabelText("Room number")).toHaveValue("");
    expect(add.getByLabelText("Floor")).toHaveValue("1");
    expect(add.getByLabelText("Room type")).toHaveDisplayValue("Twin");
  });

  it("puts a number already used at the number", async () => {
    const { user } = await show();
    await user.click(button("Add room"));
    const add = panel("Add a room");
    await user.type(add.getByLabelText("Room number"), "104");
    await user.type(add.getByLabelText("Floor"), "1");
    await user.selectOptions(add.getByLabelText("Room type"), "Twin");
    await user.click(add.getByRole("button", { name: "Add room" }));
    await waitFor(() =>
      expect(add.getByLabelText("Room number")).toHaveAccessibleDescription(
        "Another room has this number",
      ),
    );
    expect(table("Rooms").getAllByText("104")).toHaveLength(1);
  });

  it("keeps the type of a booked room, and names the booking", async () => {
    const { user, hold } = await show();
    hold({ reason: "room_has_booking", bookings: [BOOKING] });
    await user.click(button("Edit room 104"));
    const edit = panel("Edit room 104");
    await user.selectOptions(edit.getByLabelText("Room type"), "Deluxe Double");
    await user.click(edit.getByRole("button", { name: "Save room" }));
    expect(await edit.findByText(/type can't change while the room is booked/)).toBeVisible();
    expect(edit.getByRole("listitem")).toHaveTextContent("Ahmed Ali, Sat 12 Dec to Mon 14 Dec");
    expect(roomRow("104")).toHaveTextContent("Twin");
  });

  it("removes one after asking, with the version read", async () => {
    const { user, sent } = await show();
    await user.click(button("Edit room 104"));
    await user.click(button("Remove"));
    expect(sent).toEqual([]);
    await user.click(button("Remove room 104"));
    await waitFor(() => expect(table("Rooms").queryByText("104")).not.toBeInTheDocument());
    expect(sent).toEqual([{ method: "DELETE", body: { version: 2 } }]);
    expect(screen.queryByRole("region", { name: "Edit room 104" })).not.toBeInTheDocument();
  });

  it("keeps one its type can't spare, and names the first night short", async () => {
    const { user, hold } = await show();
    hold({ reason: "type_full", night: "2026-12-12" });
    await user.click(button("Edit room 104"));
    await user.click(button("Remove"));
    await user.click(button("Remove room 104"));
    expect(await screen.findByText(/The first night short is Sat 12 Dec/)).toHaveRole("alert");
    expect(button("Remove")).toBeEnabled();
    expect(roomRow("104")).toBeInTheDocument();
  });

  it("does not remove one that changed meanwhile, and shows it as it is now", async () => {
    const { user, state } = await show();
    await user.click(button("Edit room 104"));
    await user.click(button("Remove"));
    state.rooms = [roomOf({ floor: 3, version: 3 })];
    await user.click(button("Remove room 104"));
    expect(await screen.findByText(/so it was not removed/)).toHaveRole("alert");
    await waitFor(() => expect(screen.getByLabelText("Floor")).toHaveValue("3"));
  });

  it("says so when someone else removed the open room", async () => {
    const { user, state } = await show();
    await user.click(button("Edit room 104"));
    await user.type(screen.getByLabelText("Floor"), "2");
    state.rooms = [];
    await user.click(button("Save room"));
    expect(await screen.findByText("Someone else removed this room.")).toHaveRole("alert");
    expect(screen.queryByRole("button", { name: "Save room" })).not.toBeInTheDocument();
  });
});
