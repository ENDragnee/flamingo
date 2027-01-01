import type { BookingRequest } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { makeTestQueryClient, renderWithProviders } from "@waldo/testing/render";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refetchLive } from "@/shared/own-pace.client";
import { refuse } from "@/shared/testing/refusals";
import {
  createRequestHandlers,
  decided,
  many,
  MAY_ALL,
  minute,
  roomRequest,
  tableRequest,
} from "../testing/requests-api";
import { Requests } from "./requests.client";

const screenFor = (staffId = "desk-1", opensBookings = true) => (
  <Requests
    staffId={staffId}
    opensBookings={opensBookings}
    may={MAY_ALL}
    BookingForm={() => null}
    ReservationForm={() => null}
    timeZone="Africa/Addis_Ababa"
  />
);

function show(requests: BookingRequest[] = [], { opensBookings = true } = {}) {
  const api = createRequestHandlers(requests);
  server.use(...api.handlers);
  const { queryClient } = renderWithProviders(screenFor("desk-1", opensBookings));
  return {
    ...api,
    user: userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTimeAsync(ms) }),
    /** What the staff frame's one listener does on a signal (ARCH-007 §7). */
    signal: () => act(() => void refetchLive(queryClient)),
  };
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const chip = (name: string | RegExp) => screen.findByRole("button", { name });
const names = () => screen.queryAllByRole("heading", { level: 2 }).map((one) => one.textContent);
const card = async (guestName: string) =>
  (await screen.findByRole("heading", { name: guestName })).closest("li")!;
const guests = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => `Guest ${from + index}`);

// Three hours after the first requests came. The clock runs, and tests move it on.
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse(minute(190)) });
});
afterEach(() => vi.useRealTimers());

describe("Requests", () => {
  it("shows what each open request asks for, how to call the guest, its age and if it is free", async () => {
    show([
      roomRequest("Abebe Kebede", { note: "Arriving late" }),
      tableRequest("Saba Tesfaye", {
        createdAt: minute(170),
        availability: { verdict: "not_available", freeCount: 0, fullNights: [] },
      }),
    ]);
    const room = await card("Abebe Kebede");
    for (const text of [
      "Room",
      "Tue 12 Jan to Thu 14 Jan, 2 nights",
      "Deluxe Double, 2 guests",
      "3 h ago",
      "Arriving late",
      "Free",
    ]) {
      expect(within(room).getByText(text)).toBeVisible();
    }
    expect(within(room).getByRole("link", { name: "+251911234567" })).toHaveAttribute(
      "href",
      "tel:+251911234567",
    );
    const table = await card("Saba Tesfaye");
    for (const text of ["Table", "Wed 20 Jan, 20:00", "Terrace, 6 guests", "20 min ago"]) {
      expect(within(table).getByText(text)).toBeVisible();
    }
    expect(within(table).getByText("Not available")).toBeVisible();
  });

  it("Oldest first: keeps the API's order", async () => {
    show([
      roomRequest("At 11:00", { createdAt: minute(120) }),
      tableRequest("At 09:00", { createdAt: minute(0) }),
      roomRequest("At 10:00", { createdAt: minute(60) }),
    ]);
    await card("At 09:00");
    expect(names()).toEqual(["At 09:00", "At 10:00", "At 11:00"]);
  });

  it("Date passed: marks an open request whose time has gone", async () => {
    show([
      tableRequest("Yesterday", {
        datePassed: true,
        availability: { verdict: "date_passed", freeCount: null, fullNights: [] },
      }),
    ]);
    expect(within(await card("Yesterday")).getByText("Date passed")).toBeVisible();
  });

  it("shows decided requests, the newest decision first, with who, when and what became of them", async () => {
    const { user } = show([
      roomRequest("Open one"),
      roomRequest("Older", {
        ...decided("confirmed", minute(1)),
        booking: { id: "booking-1", status: "booked", label: "Older Guest, 12–14 Jan" },
      }),
      tableRequest("Newer", {
        ...decided("confirmed", minute(60)),
        reservation: { id: "r-1", status: "booked", label: "Newer Guest, Wed 20 Jan 20:00" },
      }),
      roomRequest("Refused", { ...decided("declined"), declineReason: "Fully booked" }),
    ]);
    await user.click(await chip("Confirmed"));
    const newer = await card("Newer");
    expect(names()).toEqual(["Newer", "Older"]);
    expect(newer).toHaveTextContent("Confirmed by Hana Girma, Sun 10 Jan 13:00");
    expect(newer).toHaveTextContent("Reservation: Newer Guest, Wed 20 Jan 20:00");
    expect(screen.getByRole("link", { name: "Older Guest, 12–14 Jan" })).toHaveAttribute(
      "href",
      "/bookings/booking-1",
    );
    // The chip still counts the open ones.
    expect(await chip("Open 1")).toBeVisible();

    await user.click(await chip("Declined"));
    expect(await card("Refused")).toHaveTextContent("Reason: Fully booked");
  });

  it("names the booking without a link for someone who can't open it", async () => {
    const { user } = show(
      [
        roomRequest("Older", {
          ...decided("confirmed"),
          booking: { id: "booking-1", status: "booked", label: "Older Guest, 12–14 Jan" },
        }),
      ],
      { opensBookings: false },
    );
    await user.click(await chip("Confirmed"));
    expect(await card("Older")).toHaveTextContent("Booking: Older Guest, 12–14 Jan");
    expect(screen.queryByRole("link", { name: /Older Guest/ })).not.toBeInTheDocument();
  });

  it("shows one kind alone, each chip with its count", async () => {
    const { user, reads } = show([
      roomRequest("Abebe"),
      roomRequest("Liya", { createdAt: minute(1) }),
      tableRequest("Saba"),
    ]);
    expect(await chip("Open 3")).toHaveAttribute("aria-pressed", "true");
    await user.click(await chip("Table 1"));
    await waitFor(() => expect(names()).toEqual(["Saba"]));
    expect(await chip("Room 2")).toBeVisible();
    expect(reads).toEqual(["open", "open lounge"]);
  });

  it("says so when nothing is open or decided yet", async () => {
    const { user } = show();
    expect(await screen.findByText(/^No open requests\./)).toBeVisible();
    await user.click(await chip("Declined"));
    expect(await screen.findByText("No requests have been declined yet.")).toBeVisible();
  });
});

describe("Load more", () => {
  it("Long queue: brings 120 requests 50 at a time, none twice and none missed", async () => {
    const { user, reads } = show(many(120));
    await card("Guest 50");
    expect(names()).toEqual(guests(1, 50));
    await user.click(await chip("Load more"));
    expect(
      within(await card("Guest 51")).getByRole("button", { name: "Make booking" }),
    ).toHaveFocus();
    expect(names()).toEqual(guests(1, 100));
    await user.click(await chip("Load more"));
    await card("Guest 120");
    expect(names()).toEqual(guests(1, 120));
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
    // Each time only the next page.
    expect(reads).toEqual(["open", "open after 50", "open after 100"]);
  });

  it("starts each view and kind from its own first page", async () => {
    const { user, reads } = show(many(60));
    await user.click(await chip("Load more"));
    await card("Guest 60");
    await user.click(await chip("Room 60"));
    await waitFor(() => expect(names()).toEqual(guests(1, 50)));
    expect(reads.at(-1)).toBe("open room");
  });

  it("keeps the requests when the next page does not come, and asks again", async () => {
    const { user } = show(many(60));
    await card("Guest 50");
    server.use(http.get("*/api/v1/requests", () => HttpResponse.error(), { once: true }));
    await user.click(await chip("Load more"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Can't reach the server/);
    expect(names()).toEqual(guests(1, 50));
    await user.click(await chip("Load more"));
    await card("Guest 60");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("Live", () => {
  it("reads at most once every 3 seconds, and shows the last change within 5", async () => {
    const { server: api, reads, signal } = show([roomRequest("Abebe")]);
    await card("Abebe");
    for (let i = 1; i <= 10; i += 1) {
      api.requests = [...api.requests, tableRequest(`New ${i}`, { createdAt: minute(i) })];
      signal();
      await pass(100);
    }
    expect(reads).toHaveLength(1);
    await pass(3_100);
    await card("New 10");
    expect(names()).toHaveLength(11);
    expect(reads).toHaveLength(2);
    expect(await chip("Open 11")).toBeVisible();
  });

  it("reads every loaded page again, and changes them together", async () => {
    const { user, server: api, reads, signal } = show(many(120));
    await user.click(await chip("Load more"));
    await card("Guest 100");
    // Decided elsewhere: the second page moves up by one.
    api.requests = api.requests.map((one) =>
      one.guestName === "Guest 7" ? { ...one, ...decided("declined") } : one,
    );
    signal();
    await pass(3_100);
    await card("Guest 101");
    expect(names()).toEqual(guests(1, 101).filter((name) => name !== "Guest 7"));
    expect(reads.slice(2)).toEqual(["open", "open after 51"]);
  });

  it("loses neither the signal nor the next page when they come together", async () => {
    const { user, server: api, handlers, signal } = show(many(120));
    await card("Guest 50");
    // Long after the last live read, a signal does not wait for "Load more" to finish.
    await pass(25_000);
    server.use(http.get("*/api/v1/requests", () => delay("infinite"), { once: true }));
    await user.click(await chip("Load more"));
    expect(await chip("Loading…")).toBeDisabled();
    server.use(...handlers);
    api.requests = api.requests.filter((one) => one.guestName !== "Guest 1");
    signal();
    await pass(100);
    await card("Guest 101");
    expect(names()).toEqual(guests(2, 101));
  });

  it("keeps the last answer when a live read fails, and says so", async () => {
    const { signal } = show([roomRequest("Abebe")]);
    await card("Abebe");
    server.use(http.get("*/api/v1/requests", () => HttpResponse.error()));
    signal();
    await pass(3_100);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Can't reach the server. Check the connection, then try again. The requests below may be out of date.",
    );
    expect(names()).toEqual(["Abebe"]);
  });

  it("takes the guests' details away once requests are switched off", async () => {
    const { signal } = show([roomRequest("Abebe")]);
    expect(await chip("Open 1")).toBeVisible();
    server.use(
      http.get("*/api/v1/requests", () => refuse(403, "forbidden", "Requests are switched off")),
    );
    signal();
    await pass(3_100);
    expect(await screen.findByRole("alert")).toHaveTextContent(/They are switched off/);
    expect(names()).toEqual([]);
    expect(await chip("Open")).toBeVisible();
  });
});

it("asks again when the first read fails", async () => {
  const { handlers } = createRequestHandlers([roomRequest("Abebe")]);
  server.use(http.get("*/api/v1/requests", () => HttpResponse.json(null, { status: 500 })));
  renderWithProviders(screenFor());
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the requests.");
  server.use(...handlers);
  await userEvent
    .setup({ advanceTimers: (ms) => vi.advanceTimersByTimeAsync(ms) })
    .click(await chip("Try again"));
  expect(await card("Abebe")).toBeVisible();
});

it("does not show one person's answers to the next on the same device", async () => {
  server.use(...createRequestHandlers([roomRequest("Abebe")]).handlers);
  const queryClient = makeTestQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false } });
  const first = renderWithProviders(screenFor("desk-1"), { queryClient });
  await card("Abebe");
  first.unmount();
  server.use(http.get("*/api/v1/requests", () => refuse(403, "forbidden", "No")));
  renderWithProviders(screenFor("other"), { queryClient });
  expect(names()).toEqual([]);
  expect(await screen.findByRole("alert")).toHaveTextContent(/You can't see/);
});
