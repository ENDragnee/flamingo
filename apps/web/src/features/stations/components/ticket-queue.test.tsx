import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import type { Station, Ticket } from "@waldo/api-client";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStationHandlers, queuedTicket } from "../testing/stations-api";
import { TicketQueue } from "./ticket-queue.client";

const NOW = Date.parse("2026-12-29T18:00:00.000Z");
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();

// A fixed clock. Only what the screen's clock uses: requests keep real timers.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

const BARTENDER = { id: "bartender-1", name: "Sara Bekele" };

/** Bar ticket B-`number` on a tab the signed-in bartender owns. */
const ownTab = (number: number, ticket: Partial<Ticket> = {}) =>
  queuedTicket("bar", number, ago(60), {
    bill: { id: "bill-2", label: "Yonas", kind: "tab" },
    owner: BARTENDER,
    ...ticket,
  });

function show(station: Station, tickets: Ticket[]) {
  const api = createStationHandlers(tickets);
  server.use(...api.handlers);
  renderWithProviders(<TicketQueue station={station} staffId={BARTENDER.id} />);
  return { ...api, user: userEvent.setup() };
}

const section = async (name: string) => within(await screen.findByRole("region", { name }));
const button = (name: string) => screen.findByRole("button", { name });

const card = (label: string) => screen.findByRole("article", { name: label });

describe("TicketQueue", () => {
  it("highlights K-110 after 16 minutes, and not a newer ticket", async () => {
    const { handlers } = createStationHandlers([
      queuedTicket("kitchen", 110, ago(16 * 60)),
      queuedTicket("kitchen", 111, ago(5 * 60)),
    ]);
    server.use(...handlers);
    renderWithProviders(<TicketQueue station="kitchen" staffId={BARTENDER.id} />);

    const slow = await card("K-110");
    expect(within(slow).getByText("Late")).toBeVisible();
    expect(slow).toHaveTextContent("16 min ago");
    const newer = await card("K-111");
    expect(within(newer).queryByText("Late")).not.toBeInTheDocument();
    expect(screen.getAllByRole("article")).toEqual([slow, newer]);
  });

  it("turns a ticket late on the open screen, without reading the queue again", async () => {
    const { handlers, reads } = createStationHandlers([
      queuedTicket("kitchen", 110, ago(14 * 60 + 50)),
    ]);
    server.use(...handlers);
    renderWithProviders(<TicketQueue station="kitchen" staffId={BARTENDER.id} />);
    const ticket = await card("K-110");
    expect(within(ticket).queryByText("Late")).not.toBeInTheDocument();

    act(() => vi.advanceTimersByTime(30_000));
    expect(within(ticket).getByText("Late")).toBeVisible();
    expect(reads).toEqual(["kitchen"]);
  });

  it("follows the venue's own limit", async () => {
    server.use(...createStationHandlers([queuedTicket("bar", 7, ago(16 * 60))], 20).handlers);
    renderWithProviders(<TicketQueue station="bar" staffId={BARTENDER.id} />);
    expect(within(await card("B-7")).queryByText("Late")).not.toBeInTheDocument();
  });

  it("shows whose the ticket is and what to prepare", async () => {
    const items = [
      { itemName: "Tibs", serveName: "Regular", quantity: 2, note: "No chilli" },
      { itemName: "Kitfo", serveName: "Half", quantity: 1, note: null },
    ];
    server.use(...createStationHandlers([queuedTicket("kitchen", 3, ago(60), { items })]).handlers);
    renderWithProviders(<TicketQueue station="kitchen" staffId={BARTENDER.id} />);
    const ticket = await card("K-3");
    expect(ticket).toHaveTextContent("Table 2");
    expect(ticket).toHaveTextContent("Hana Girma · 1 min ago");
    expect(ticket).toHaveTextContent("2× TibsNo chilli");
    expect(ticket).toHaveTextContent("1× Kitfo, Half");
  });

  it("says when there is nothing to prepare", async () => {
    server.use(...createStationHandlers([]).handlers);
    renderWithProviders(<TicketQueue station="bar" staffId={BARTENDER.id} />);
    expect(await screen.findByText("No tickets to prepare.")).toBeVisible();
  });

  it("says so when the tickets cannot be read", async () => {
    server.use(
      http.get("*/api/v1/stations/:station/tickets", () =>
        HttpResponse.json(null, { status: 500 }),
      ),
    );
    createStationHandlers([]);
    renderWithProviders(<TicketQueue station="bar" staffId={BARTENDER.id} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the tickets");
  });

  it("marks a ticket ready, which moves it to Ready for pickup", async () => {
    const { user, received } = show("kitchen", [
      queuedTicket("kitchen", 104, ago(60)),
      queuedTicket("kitchen", 105, ago(30)),
    ]);
    await user.click(await button("Ready K-104"));

    const toPrepare = await section("To prepare");
    expect(await toPrepare.findByText("K-104 is ready for pickup.")).toBeVisible();
    const ready = await section("Ready for pickup");
    const moved = await ready.findByRole("article", { name: "K-104" });
    expect(moved).toHaveTextContent("Hana Girma · ready just now");
    expect(moved).toHaveTextContent("Waiting for Hana Girma to pick up.");
    expect(within(moved).queryByRole("button")).not.toBeInTheDocument();
    expect(toPrepare.getAllByRole("article")).toHaveLength(1);
    expect(received).toEqual([{ id: "kitchen-104", action: "ready", key: expect.any(String) }]);
  });

  it("serves the bartender's own tab in one tap, from either list", async () => {
    const { user, received } = show("bar", [
      ownTab(7),
      ownTab(8, { status: "ready", readyAt: ago(30) }),
    ]);
    expect(await button("Ready B-7")).toBeVisible();
    await user.click(await button("Serve B-7"));
    expect(await (await section("To prepare")).findByText("B-7 is served.")).toBeVisible();
    await user.click(await button("Serve B-8"));
    expect(await (await section("Ready for pickup")).findByText("B-8 is served.")).toBeVisible();

    const served = await section("Served in the last two hours");
    await waitFor(() => expect(served.getAllByRole("listitem")).toHaveLength(2));
    expect(received.map(({ id, action }) => [id, action])).toEqual([
      ["bar-7", "counter-serve"],
      ["bar-8", "counter-serve"],
    ]);
  });

  it("offers no Serve on anyone else's ticket", async () => {
    show("bar", [queuedTicket("bar", 9, ago(60))]);
    expect(await button("Ready B-9")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Serve B-9" })).not.toBeInTheDocument();
  });

  it("lists what was served, with its items and when", async () => {
    show("bar", [ownTab(3, { status: "served", readyAt: ago(600), servedAt: ago(600) })]);
    const served = await section("Served in the last two hours");
    expect(served.getByRole("listitem")).toHaveTextContent("B-3 · Yonas1× Tibs10 min ago");
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  it("says that someone else was first, and moves the ticket", async () => {
    const { user, readyElsewhere } = show("kitchen", [queuedTicket("kitchen", 104, ago(60))]);
    const ready = await button("Ready K-104");
    readyElsewhere("kitchen-104");
    await user.click(ready);
    const toPrepare = await section("To prepare");
    expect(await toPrepare.findByText("K-104: This ticket was already handled.")).toBeVisible();
    expect(await toPrepare.findByText("No tickets to prepare.")).toBeVisible();
    expect(await (await section("Ready for pickup")).findByRole("article")).toBeVisible();
  });

  it("sends an action that got no answer again under the same key", async () => {
    const { user, received } = show("kitchen", [queuedTicket("kitchen", 104, ago(60))]);
    const lost: (string | null)[] = [];
    server.use(
      http.post(
        "*/api/v1/tickets/:id/ready",
        ({ request }) => {
          lost.push(request.headers.get("idempotency-key"));
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await user.click(await button("Ready K-104"));
    expect(await within(await card("K-104")).findByText(/Can't reach the server/)).toBeVisible();

    await user.click(await button("Ready K-104"));
    expect(await screen.findByText("K-104 is ready for pickup.")).toBeVisible();
    expect(lost).toEqual([expect.any(String)]);
    expect(received.map(({ key }) => key)).toEqual(lost);
  });

  it("stays pending until the queue is read again, so a second tap sends nothing", async () => {
    const { user, received, reads } = show("kitchen", [queuedTicket("kitchen", 104, ago(60))]);
    const ready = await button("Ready K-104");
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      // Holds the next read, then leaves it to the handler above.
      http.get("*/api/v1/stations/:station/tickets", async () => {
        await held;
      }),
    );
    await user.click(ready);
    expect(await screen.findByText("K-104 is ready for pickup.")).toBeVisible();
    expect(ready).toHaveAttribute("aria-disabled", "true");
    await user.click(ready);
    expect(reads).toHaveLength(1);

    answer();
    expect(await (await section("Ready for pickup")).findByRole("article")).toBeVisible();
    expect(received).toHaveLength(1);
  });
});
