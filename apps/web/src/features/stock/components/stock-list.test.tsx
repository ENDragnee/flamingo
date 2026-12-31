import { listStockItemsQueryKey, type StockItem, type StockItemList } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { refuse } from "@/shared/testing/refusals";
import { createStockApi, stockOf } from "../testing/stock-api";
import { StockList } from "./stock-list.client";

vi.mock("next/navigation", () => import("../testing/address"));
beforeEach(() => window.history.replaceState(null, "", "/stock"));

const ONLY_READS = { wasteStations: [], receives: false, counts: false, manages: false };
const READER = { may: ONLY_READS, timeZone: "Africa/Addis_Ababa" };

async function show(
  items: StockItem[],
  {
    stations = ["bar"],
    day,
  }: { stations?: ("bar" | "kitchen")[]; day?: StockItemList["day"] } = {},
) {
  server.use(...createStockApi(items, day));
  const { queryClient } = renderWithProviders(<StockList stations={stations} {...READER} />);
  await waitFor(() => expect(document.querySelector(".animate-pulse")).toBeNull());
  return {
    user: userEvent.setup(),
    readAgain: () =>
      act(() => queryClient.invalidateQueries({ queryKey: listStockItemsQueryKey() })),
  };
}

const names = () => screen.queryAllByRole("heading", { level: 2 }).map((one) => one.textContent);
const card = (name: string) => screen.getByRole("article", { name });
const chip = (name: string) => screen.getByRole("button", { name });
const search = () => screen.getByRole("searchbox", { name: "Search the stock" });

const TONIC = stockOf("Tonic", { category: "Mixers", low: true, onHand: 200, packs: null });
const WHISKY = stockOf("Johnnie Walker Black", {
  onHand: 4_160,
  packs: { whole: 5, rest: 410 },
  usedToday: 480,
  wasteToday: 40,
});
const DRAFT = stockOf("Habesha draft", { category: "Beer", lossPercent: 12 });
const OIL = stockOf("Oil", { station: "kitchen", category: "Dry store" });

describe("the cards", () => {
  it("shows what is on hand, the loss, and what today used", async () => {
    await show([TONIC, DRAFT, WHISKY]);
    expect(names()).toEqual(["Tonic", "Habesha draft", "Johnnie Walker Black"]);
    const whisky = within(card("Johnnie Walker Black"));
    expect(whisky.getByText("5 bottles + 410 ml")).toBeVisible();
    expect(whisky.getByText("4,160 ml")).toBeVisible();
    expect(whisky.getByText("used 480 ml today · waste 40 ml")).toBeVisible();
    expect(whisky.queryByText(/line loss/)).toBeNull();
    expect(within(card("Habesha draft")).getByText("12% line loss")).toBeVisible();
    expect(within(card("Tonic")).getByText("Low")).toBeVisible();
    expect(whisky.getByText("Counted Wed 30 Dec, 12:00")).toBeVisible();
    // Someone who only reads has nothing to press on a card.
    expect(whisky.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add item" })).toBeNull();
  });

  it("shows only the base units below zero, and that a count is needed", async () => {
    await show([stockOf("Gin", { onHand: -90, packs: null, low: true, countNeeded: true })]);
    const gin = within(card("Gin"));
    expect(gin.getByText("-90 ml")).toBeVisible();
    expect(gin.getByText("Count needed")).toBeVisible();
    expect(gin.queryByText("Low")).toBeNull();
    expect(gin.queryByText(/bottle/)).toBeNull();
  });

  it("marks a closed day's figures", async () => {
    await show([WHISKY], { day: { businessDate: "2026-12-13", open: false } });
    expect(screen.getByText("Used and waste: Sun 13 Dec, day closed")).toBeVisible();
    expect(card("Johnnie Walker Black")).toHaveTextContent("used 480 ml on Sun 13 Dec");
    expect(card("Johnnie Walker Black")).not.toHaveTextContent("today");
  });

  it("has no figures before the first day", async () => {
    await show([WHISKY], { day: null });
    expect(screen.getByText(/once a business day has been opened/)).toBeVisible();
    expect(card("Johnnie Walker Black")).not.toHaveTextContent("used");
  });
});

describe("finding an item", () => {
  it("filters by the chips and by name", async () => {
    const { user } = await show([TONIC, DRAFT, WHISKY]);
    await user.click(chip("Low 1"));
    expect(names()).toEqual(["Tonic"]);
    expect(chip("Low 1")).toHaveAttribute("aria-pressed", "true");
    await user.click(chip("Count needed 0"));
    expect(screen.getByText("Nothing needs a count.")).toBeVisible();
    await user.click(chip("Spirits 1"));
    expect(names()).toEqual(["Johnnie Walker Black"]);
    await user.type(search(), "habesha");
    expect(screen.getByText("Nothing matches that search.")).toBeVisible();
    await user.click(chip("All 3"));
    expect(names()).toEqual(["Habesha draft"]);
  });

  it("has no station switch for someone of one station", async () => {
    await show([WHISKY]);
    expect(screen.queryByRole("group", { name: "Station" })).toBeNull();
  });

  it("switches between the bar and the kitchen for someone who may see both", async () => {
    const { user } = await show([WHISKY, OIL], { stations: ["bar", "kitchen"] });
    expect(names()).toEqual(["Johnnie Walker Black"]);
    await user.click(chip("Spirits 1"));
    await user.click(chip("Kitchen"));
    // The kitchen has no such category, so all of its items show.
    expect(names()).toEqual(["Oil"]);
    expect(chip("All 1")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /Spirits/ })).toBeNull();
  });

  it("says when there are no items", async () => {
    await show([]);
    expect(screen.getByText("There are no stock items here yet.")).toBeVisible();
  });
});

describe("the never-counted warning", () => {
  it("counts both stations, whichever is shown, and goes once all are counted", async () => {
    const { readAgain } = await show(
      [
        WHISKY,
        { ...OIL, countedAt: null },
        stockOf("Rice", { station: "kitchen", countedAt: null }),
      ],
      { stations: ["bar", "kitchen"] },
    );
    expect(
      screen.getByText(
        "2 items have never been counted. Enter opening counts before switching stock tracking on.",
      ),
    ).toBeVisible();
    server.use(...createStockApi([WHISKY, OIL]));
    await readAgain();
    await waitFor(() => expect(screen.queryByText(/never been counted/)).toBeNull());
  });
});

describe("when the list does not come", () => {
  it.each([
    [
      "it is refused",
      () => refuse(403, "forbidden", "You do not have permission to do this"),
      /You can't see the stock/,
    ],
    ["the server cannot be reached", () => HttpResponse.error(), /Can't reach the server/],
    [
      "the server fails",
      () => refuse(500, "internal", "Something went wrong"),
      /Couldn't load the stock/,
    ],
  ])("says so when %s", async (_case, answer, message) => {
    createStockApi([]);
    server.use(http.get("*/api/v1/stock/items", answer));
    renderWithProviders(<StockList stations={["bar"]} {...READER} />);
    expect(await screen.findByText(message)).toHaveRole("alert");
  });

  it("takes the amounts away once they are refused, and keeps them through a failure", async () => {
    const { readAgain } = await show([WHISKY]);
    server.use(http.get("*/api/v1/stock/items", () => HttpResponse.error()));
    await readAgain();
    expect(names()).toEqual(["Johnnie Walker Black"]);
    server.use(
      http.get("*/api/v1/stock/items", () =>
        refuse(403, "forbidden", "You do not have permission"),
      ),
    );
    await readAgain();
    expect(await screen.findByText(/You can't see the stock/)).toBeVisible();
    expect(names()).toEqual([]);
  });
});
