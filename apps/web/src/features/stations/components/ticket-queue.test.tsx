import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { act, screen, within } from "@testing-library/react";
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

const card = (label: string) => screen.findByRole("article", { name: label });

describe("TicketQueue", () => {
  it("highlights K-110 after 16 minutes, and not a newer ticket", async () => {
    const { handlers } = createStationHandlers([
      queuedTicket("kitchen", 110, ago(16 * 60)),
      queuedTicket("kitchen", 111, ago(5 * 60)),
    ]);
    server.use(...handlers);
    renderWithProviders(<TicketQueue station="kitchen" />);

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
    renderWithProviders(<TicketQueue station="kitchen" />);
    const ticket = await card("K-110");
    expect(within(ticket).queryByText("Late")).not.toBeInTheDocument();

    act(() => vi.advanceTimersByTime(30_000));
    expect(within(ticket).getByText("Late")).toBeVisible();
    expect(reads).toEqual(["kitchen"]);
  });

  it("follows the venue's own limit", async () => {
    server.use(...createStationHandlers([queuedTicket("bar", 7, ago(16 * 60))], 20).handlers);
    renderWithProviders(<TicketQueue station="bar" />);
    expect(within(await card("B-7")).queryByText("Late")).not.toBeInTheDocument();
  });

  it("shows whose the ticket is and what to prepare", async () => {
    const items = [
      { itemName: "Tibs", serveName: "Regular", quantity: 2, note: "No chilli" },
      { itemName: "Kitfo", serveName: "Half", quantity: 1, note: null },
    ];
    server.use(...createStationHandlers([queuedTicket("kitchen", 3, ago(60), { items })]).handlers);
    renderWithProviders(<TicketQueue station="kitchen" />);
    const ticket = await card("K-3");
    expect(ticket).toHaveTextContent("Table 2");
    expect(ticket).toHaveTextContent("Hana Girma · 1 min ago");
    expect(ticket).toHaveTextContent("2× TibsNo chilli");
    expect(ticket).toHaveTextContent("1× Kitfo, Half");
  });

  it("says when there is nothing to prepare", async () => {
    server.use(...createStationHandlers([]).handlers);
    renderWithProviders(<TicketQueue station="bar" />);
    expect(await screen.findByText("No tickets to prepare.")).toBeVisible();
  });

  it("says so when the tickets cannot be read", async () => {
    server.use(
      http.get("*/api/v1/stations/:station/tickets", () =>
        HttpResponse.json(null, { status: 500 }),
      ),
    );
    createStationHandlers([]);
    renderWithProviders(<TicketQueue station="bar" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the tickets");
  });
});
