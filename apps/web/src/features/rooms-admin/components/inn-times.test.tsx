import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { createRoomsApi } from "../testing/rooms-api";
import { InnTimes } from "./inn-times.client";

async function show() {
  const api = createRoomsApi();
  server.use(...api.handlers);
  renderWithProviders(<InnTimes />);
  await screen.findByRole("form", { name: "Check-in and check-out times" });
  return { ...api, user: userEvent.setup() };
}

const checkIn = () => screen.getByLabelText("Check-in from");
const checkOut = () => screen.getByLabelText("Check-out by");
const save = () => screen.getByRole("button", { name: "Save times" });
const set = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

describe("InnTimes", () => {
  it("shows the times, and says when a new check-out time applies", async () => {
    await show();
    expect(checkIn()).toHaveValue("14:00");
    expect(checkOut()).toHaveValue("11:00");
    expect(screen.getByText(/A new check-out time applies from the next night/)).toBeVisible();
    expect(save()).toBeDisabled();
  });

  it("saves both times with the version read", async () => {
    const { user, sent } = await show();
    set(checkOut(), "12:00");
    await user.click(save());
    expect(await screen.findByText("Saved")).toBeVisible();
    expect(sent).toEqual([
      { method: "PATCH", body: { checkInTime: "14:00", checkOutTime: "12:00", version: 7 } },
    ]);
    expect(checkOut()).toHaveValue("12:00");
  });

  it("asks for a time that was emptied", async () => {
    const { user, sent } = await show();
    set(checkIn(), "");
    await user.click(save());
    expect(checkIn()).toHaveAccessibleDescription("Enter a time such as 14:00");
    expect(sent).toEqual([]);
  });

  it("says the times changed meanwhile, and shows the new ones", async () => {
    const { user, state } = await show();
    set(checkOut(), "12:00");
    state.settings = { ...state.settings, checkOutTime: "10:30", version: 8 };
    await user.click(save());
    expect(await screen.findByText(/Someone else changed the settings meanwhile/)).toHaveRole(
      "alert",
    );
    await waitFor(() => expect(checkOut()).toHaveValue("10:30"));
  });

  it("says so when the times cannot be loaded", async () => {
    createRoomsApi();
    server.use(http.get("*/api/v1/inn/settings", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(<InnTimes />);
    expect(await screen.findByText(/Couldn't load the check-in/)).toHaveRole("alert");
  });
});
