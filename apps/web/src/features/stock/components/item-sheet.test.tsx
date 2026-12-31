import { onlineManager } from "@tanstack/react-query";
import type { StockItem, StockMovement } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refuse } from "@/shared/testing/refusals";
import { createStockBook, movementOf, stockOf } from "../testing/stock-api";
import type { StockRights } from "../view-models/stock";
import { StockList } from "./stock-list.client";

vi.mock("next/navigation", () => import("../testing/address"));
beforeEach(() => window.history.replaceState(null, "", "/stock"));
afterEach(() => onlineManager.setOnline(true));

const ADMIN: StockRights = {
  wasteStations: ["bar", "kitchen"],
  receives: true,
  counts: true,
  manages: true,
};
const BARTENDER: StockRights = {
  wasteStations: ["bar"],
  receives: false,
  counts: false,
  manages: false,
};

const CAMPARI = stockOf("Campari", { usedToday: 60, recipeCount: 2, lossPercent: 12.5 });
const OIL = stockOf("Oil", { station: "kitchen", category: "Dry store" });
const HISTORY: StockMovement[] = [
  movementOf(3, { kind: "waste", quantity: -40, balanceAfter: 1_500, reason: "Dropped glass" }),
  movementOf(2, {
    kind: "consume",
    quantity: -60,
    balanceAfter: 1_540,
    ticket: { id: "ticket-1", label: "B-12" },
  }),
  movementOf(1, { quantity: 1_600, balanceAfter: 1_600 }),
];

interface Shown {
  may?: StockRights;
  stations?: ("bar" | "kitchen")[];
  history?: Record<string, StockMovement[]>;
}

function show(
  items: StockItem[],
  { may = ADMIN, stations = ["bar", "kitchen"], history = {} }: Shown = {},
) {
  const book = createStockBook(items, history);
  server.use(...book.handlers);
  renderWithProviders(<StockList stations={stations} may={may} timeZone="Africa/Addis_Ababa" />);
  return { ...book, user: userEvent.setup() };
}

const link = (name: string) => screen.findByRole("link", { name });
const sheet = () => within(screen.getByRole("dialog"));
const press = (name: string) => sheet().getByRole("button", { name });
const rows = () =>
  within(sheet().getByRole("list", { name: "Movements" }))
    .getAllByRole("listitem")
    .map((row) => row.textContent);
const chip = (name: string) =>
  within(sheet().getByRole("group", { name: "What to show of the history" })).getByRole("button", {
    name,
  });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const address = () => window.location.pathname + window.location.search;

describe("the address", () => {
  it("is the item's while its sheet is open, and Close goes back to the list", async () => {
    const { user } = show([CAMPARI]);
    const before = window.history.length;
    await user.click(await link("Campari"));
    expect(address()).toBe("/stock?item=stock-Campari");
    expect(await screen.findByRole("dialog", { name: "Campari" })).toBeVisible();
    await user.click(press("Close"));
    await closed();
    expect(address()).toBe("/stock");
    // One step was added, and the list is before it, so Back leaves the screen.
    expect(window.history.length).toBe(before + 1);
    await waitFor(() => expect(screen.getByRole("link", { name: "Campari" })).toHaveFocus());
  });

  it("closes with Back, and opens again with Forward", async () => {
    const { user } = show([CAMPARI]);
    await user.click(await link("Campari"));
    expect(await screen.findByRole("dialog")).toBeVisible();
    act(() => window.history.back());
    await closed();
    act(() => window.history.forward());
    expect(await screen.findByRole("dialog", { name: "Campari" })).toBeVisible();
    await user.click(press("Close"));
    await closed();
    expect(address()).toBe("/stock");
  });

  it("opens the item of a link, whichever station is shown", async () => {
    window.history.replaceState(null, "", "/stock?item=stock-Oil");
    const { user } = show([CAMPARI, OIL], { history: { Oil: HISTORY } });
    expect(await screen.findByRole("dialog", { name: "Oil" })).toBeVisible();
    expect(sheet().getByText("Kitchen · Dry store")).toBeVisible();
    await user.click(press("Close"));
    await closed();
    expect(address()).toBe("/stock");
  });

  it("opens another item when a link leads there from the screen itself", async () => {
    show([CAMPARI, OIL]);
    await link("Campari");
    act(() => window.history.pushState(null, "", "/stock?item=stock-Oil"));
    expect(await screen.findByRole("dialog", { name: "Oil" })).toBeVisible();
  });

  it("leaves a form that is open as it was typed, and shows the item after it", async () => {
    const { user } = show([CAMPARI]);
    await link("Campari");
    await user.click(screen.getByRole("button", { name: "Receive" }));
    await user.type(sheet().getByRole("textbox", { name: "How many bottles?" }), "3");
    act(() => window.history.pushState(null, "", "/stock?item=stock-Campari"));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(sheet().getByRole("textbox", { name: "How many bottles?" })).toHaveValue("3");
    await user.click(press("Cancel"));
    expect(await screen.findByRole("dialog", { name: "Campari" })).toBeVisible();
  });
});

describe("an item that can't be shown", () => {
  const openLink = (item: string) => window.history.replaceState(null, "", `/stock?item=${item}`);

  it("says when there is none", async () => {
    openLink("stock-Gone");
    show([CAMPARI]);
    expect(await screen.findByText(/There is no such stock item/)).toHaveRole("alert");
    expect(sheet().queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("says that it is the other station's", async () => {
    openLink("stock-Oil");
    const book = show([CAMPARI], { may: BARTENDER, stations: ["bar"] });
    server.use(http.get("*/api/v1/stock/items/:id", () => refuse(403, "forbidden", "No")));
    expect(
      await screen.findByText(
        "This item is in the kitchen's stock, which your role doesn't include. Ask admin.",
      ),
    ).toBeVisible();
    expect(sheet().queryByText("History")).toBeNull();
    expect(book.sent).toEqual([]);
  });

  it("says that stock is switched off when the list is refused too", async () => {
    openLink("stock-Campari");
    show([CAMPARI], { may: BARTENDER, stations: ["bar"] });
    server.use(
      http.get("*/api/v1/stock/items", () => refuse(403, "forbidden", "No")),
      http.get("*/api/v1/stock/items/:id", () => refuse(403, "forbidden", "No")),
    );
    await waitFor(() =>
      expect(sheet().getByRole("alert")).toHaveTextContent(/You can't see the stock/),
    );
  });

  it("says that there is no connection, and reads it on Try again", async () => {
    openLink("stock-Campari");
    const { user, handlers } = show([CAMPARI]);
    server.use(http.get("*/api/v1/stock/items/:id", () => HttpResponse.error()));
    onlineManager.setOnline(false);
    expect(await sheet().findByText(/Can't reach the server/)).toBeVisible();
    onlineManager.setOnline(true);
    server.use(...handlers);
    await user.click(press("Try again"));
    expect(await screen.findByRole("dialog", { name: "Campari" })).toBeVisible();
  });

  it("shows an archived item with its history, and who can restore it", async () => {
    openLink("stock-Campari");
    show([{ ...CAMPARI, archivedAt: "2026-12-31T08:00:00.000Z" }], {
      may: BARTENDER,
      stations: ["bar"],
      history: { Campari: HISTORY },
    });
    expect(await screen.findByText(/This item is archived.*Admin can restore it\./)).toBeVisible();
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(sheet().queryByRole("button", { name: "Restore" })).toBeNull();
  });
});

describe("the item", () => {
  it("shows its facts, and no way to change them for a bartender", async () => {
    const { user } = show([CAMPARI], { may: BARTENDER, stations: ["bar"] });
    await user.click(await link("Campari"));
    const facts = [...document.querySelectorAll("dl > div")].map((one) =>
      [...one.children].map((part) => part.textContent).join(": "),
    );
    expect(facts).toEqual([
      "Pack: 1 bottle is 750 ml",
      "Low at: 750 ml",
      "Line loss: 12.5%",
      "Used today: 60 ml",
      "Waste today: 0 ml",
      "Last counted: Wed 30 Dec, 12:00",
      "In recipes: 2 serves",
    ]);
    expect(sheet().queryByRole("button", { name: "Edit" })).toBeNull();
    expect(sheet().queryByRole("button", { name: "Archive" })).toBeNull();
  });
});

describe("the history", () => {
  it("shows each movement on the venue's clock (Ledger always matches on hand)", async () => {
    const { user } = show([CAMPARI], { history: { Campari: HISTORY } });
    await user.click(await link("Campari"));
    await waitFor(() =>
      expect(rows()).toEqual([
        "WasteDropped glassWed 30 Dec, 12:03 · Selam-40 ml1,500 ml after",
        "Used, ticket B-12Wed 30 Dec, 12:02 · Selam-60 ml1,540 ml after",
        "DeliveryWed 30 Dec, 12:01 · Selam+1,600 ml1,600 ml after",
      ]),
    );
  });

  it("filters by kind, and says when there is none of it", async () => {
    const { user } = show([CAMPARI], { history: { Campari: HISTORY } });
    await user.click(await link("Campari"));
    await waitFor(() => expect(rows()).toHaveLength(3));
    await user.click(chip("Waste"));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(chip("Waste")).toHaveAttribute("aria-pressed", "true");
    // What was on hand after it is the same, whatever is left out.
    expect(rows()[0]).toContain("1,500 ml after");
    await user.click(chip("Counts"));
    expect(await sheet().findByText("No count has corrected it yet.")).toBeVisible();
    await user.click(chip("All"));
    await waitFor(() => expect(rows()).toHaveLength(3));
  });

  it("brings 50 more at a time, each once (History pages)", async () => {
    const history = Array.from({ length: 120 }, (_, index) => movementOf(120 - index));
    const { user } = show([CAMPARI], { history: { Campari: history } });
    await user.click(await link("Campari"));
    await waitFor(() => expect(rows()).toHaveLength(50));
    await user.click(press("Load more"));
    await waitFor(() => expect(rows()).toHaveLength(100));
    const items = () =>
      within(sheet().getByRole("list", { name: "Movements" })).getAllByRole("listitem");
    await waitFor(() => expect(items()[50]).toHaveFocus());
    await user.click(press("Load more"));
    await waitFor(() => expect(rows()).toHaveLength(120));
    expect(sheet().queryByRole("button", { name: "Load more" })).toBeNull();
    expect(new Set(rows()).size).toBe(120);
  });

  it("keeps what it has when the next page does not come", async () => {
    const history = Array.from({ length: 60 }, (_, index) => movementOf(60 - index));
    const { user, handlers } = show([CAMPARI], { history: { Campari: history } });
    await user.click(await link("Campari"));
    await waitFor(() => expect(rows()).toHaveLength(50));
    server.use(http.get("*/api/v1/stock/items/:id/movements", () => HttpResponse.error()));
    await user.click(press("Load more"));
    expect(await sheet().findByText(/Can't reach the server/)).toHaveRole("alert");
    expect(rows()).toHaveLength(50);
    server.use(...handlers);
    await user.click(press("Load more"));
    await waitFor(() => expect(rows()).toHaveLength(60));
  });

  it("says when nothing happened yet, or when it could not be read", async () => {
    const { user, handlers } = show([CAMPARI]);
    server.use(http.get("*/api/v1/stock/items/:id/movements", () => HttpResponse.error()));
    await user.click(await link("Campari"));
    expect(await sheet().findByText(/Can't reach the server/)).toBeVisible();
    // The facts do not wait for it.
    expect(sheet().getByText("On hand")).toBeVisible();
    server.use(...handlers);
    await user.click(press("Try again"));
    expect(await sheet().findByText("Nothing has gone in or out of this item yet.")).toBeVisible();
  });

  it("is read again after a write from the card, with the facts", async () => {
    const { user } = show([CAMPARI], { history: { Campari: [...HISTORY] } });
    await user.click(await link("Campari"));
    await waitFor(() => expect(rows()).toHaveLength(3));
    // The form is over the list, while the address still has the item.
    act(() => window.history.back());
    await closed();
    await user.click(screen.getByRole("button", { name: "Receive" }));
    await user.type(sheet().getByRole("textbox", { name: "How many bottles?" }), "1");
    act(() => window.history.forward());
    await waitFor(() => expect(address()).toBe("/stock?item=stock-Campari"));
    await user.click(press("Save delivery"));
    expect(await screen.findByRole("dialog", { name: "Campari" })).toBeVisible();
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(rows()[0]).toContain("+750 ml2,250 ml after");
    expect(sheet().getByText("3 bottles")).toBeVisible();
  });
});
