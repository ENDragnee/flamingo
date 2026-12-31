import { onlineManager } from "@tanstack/react-query";
import type { StockItem } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refuse } from "@/shared/testing/refusals";
import { createStockBook, stockOf } from "../testing/stock-api";
import type { StockRights } from "../view-models/stock";
import { StockList } from "./stock-list.client";

vi.mock("next/navigation", () => import("../testing/address"));
beforeEach(() => window.history.replaceState(null, "", "/stock"));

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

async function show(
  items: StockItem[],
  may: StockRights = ADMIN,
  stations: ("bar" | "kitchen")[] = ["bar", "kitchen"],
) {
  const book = createStockBook(items);
  server.use(...book.handlers);
  renderWithProviders(<StockList stations={stations} may={may} timeZone="Africa/Addis_Ababa" />);
  await waitFor(() => expect(document.querySelector(".animate-pulse")).toBeNull());
  return { ...book, user: userEvent.setup() };
}

const card = (name: string) => within(screen.getByRole("article", { name }));
const sheet = () => within(screen.getByRole("dialog"));
const press = (name: string | RegExp) => sheet().getByRole("button", { name });
const field = (name: string | RegExp) => sheet().getByRole("textbox", { name });
const pick = (name: string) => sheet().getByRole("radio", { name });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const alertText = (text: RegExp) =>
  waitFor(() =>
    expect(
      sheet()
        .getAllByRole("alert")
        .map((one) => one.textContent)
        .join(),
    ).toMatch(text),
  );
const noAnswer = () => HttpResponse.error();

const WHISKY = stockOf("Johnnie Walker Black", {
  onHand: 4_160,
  packs: { whole: 5, rest: 410 },
  lowAt: 0,
});
const DRAFT = stockOf("Habesha draft", {
  category: "Beer",
  onHand: 9_200,
  packSize: null,
  packLabel: null,
  packs: null,
  lowAt: 0,
});
const BEER = stockOf("St. George", {
  unit: "piece",
  packSize: 24,
  packLabel: "case",
  onHand: 0,
  packs: { whole: 0, rest: 0 },
});
const BEEF = stockOf("Beef, lean", {
  station: "kitchen",
  unit: "g",
  packSize: null,
  packLabel: null,
});

afterEach(() => onlineManager.setOnline(true));

describe("what a card offers", () => {
  it("follows the permissions and the item's station", async () => {
    await show([WHISKY, stockOf("Tonic", { station: "kitchen" })], BARTENDER, ["bar"]);
    const names = (name: string) =>
      card(name)
        .queryAllByRole("button")
        .map((one) => one.textContent);
    expect(names("Johnnie Walker Black")).toEqual(["Log waste"]);
    expect(names("Tonic")).toEqual([]);
    expect(screen.queryByRole("button", { name: "Archived items" })).toBeNull();
  });

  it("offers admin all three", async () => {
    await show([WHISKY]);
    const buttons = card("Johnnie Walker Black").getAllByRole("button");
    expect(buttons.map((one) => one.textContent)).toEqual(["Log waste", "Receive", "Count"]);
  });
});

describe("Log waste", () => {
  it("takes the amount off, with its reason (Dropped glass)", async () => {
    const { user, sent } = await show([WHISKY], BARTENDER, ["bar"]);
    await user.click(card("Johnnie Walker Black").getByRole("button", { name: "Log waste" }));
    await user.type(field("How many ml?"), "40");
    await user.click(pick("Dropped glass"));
    await user.click(press("Log waste"));
    await closed();
    expect(sent).toMatchObject([
      { what: "waste", body: { quantity: 40, in: "units", reason: "Dropped glass" } },
    ]);
    expect(sent[0]!.key).toBeTruthy();
    const whisky = card("Johnnie Walker Black");
    expect(whisky.getByText("4,120 ml")).toBeVisible();
    expect(whisky.getByText("Logged 40 ml of waste")).toBeVisible();
    await waitFor(() => expect(whisky.getByRole("button", { name: "Log waste" })).toHaveFocus());
  });

  it("asks for the reason, and sends nothing without one (Waste without a reason)", async () => {
    const { user, sent } = await show([BEEF], ADMIN, ["kitchen"]);
    await user.click(card("Beef, lean").getByRole("button", { name: "Log waste" }));
    expect(sheet().queryByRole("group", { name: "Amount in" })).toBeNull();
    await user.type(field("How many g?"), "500");
    await user.click(press("Log waste"));
    expect(sheet().getByText("Enter why it was wasted")).toBeVisible();
    await user.click(pick("Other"));
    await user.click(press("Log waste"));
    expect(field("The reason")).toHaveFocus();
    expect(field("The reason")).toHaveAccessibleDescription("Enter why it was wasted");
    expect(sent).toEqual([]);
  });

  it("sends only the very same request again when no answer came", async () => {
    const { user, sent, refusals } = await show([WHISKY]);
    refusals.push(noAnswer);
    const open = () =>
      user.click(card("Johnnie Walker Black").getByRole("button", { name: "Log waste" }));
    await open();
    await user.type(field("How many ml?"), "40");
    await user.click(pick("Spilt"));
    await user.click(press("Log waste"));
    await alertText(/may be logged already/);
    expect(field("How many ml?")).toHaveAttribute("readonly");
    // Closed and opened again, it still holds what was sent.
    await user.click(press("Cancel"));
    await closed();
    await open();
    expect(field("How many ml?")).toHaveValue("40");
    await user.click(press("Try again"));
    await closed();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(card("Johnnie Walker Black").getByText("4,120 ml")).toBeVisible();
  });

  it("says at once that there is no connection, and keeps what was typed", async () => {
    const { user, refusals } = await show([WHISKY]);
    refusals.push(noAnswer);
    await user.click(card("Johnnie Walker Black").getByRole("button", { name: "Log waste" }));
    await user.type(field("How many ml?"), "40");
    await user.click(pick("Spilt"));
    onlineManager.setOnline(false);
    await user.click(press("Log waste"));
    await alertText(/No answer came.*Check the connection/);
    expect(field("How many ml?")).toHaveValue("40");
  });

  it.each([
    [
      "the item was archived",
      () => refuse(409, "conflict", "This stock item is archived", { reason: "archived" }),
      /has been archived, so nothing was saved/,
    ],
    ["stock is switched off", () => refuse(403, "forbidden", "No"), /switched off for you/],
  ])("keeps what was typed when %s", async (_case, answer, message) => {
    const { user, refusals, change } = await show([WHISKY]);
    // The list is refused or loses the item too, and the form stays.
    refusals.push(() => {
      change("Johnnie Walker Black", { archivedAt: "2026-12-31T09:00:00.000Z" });
      if (answer().status === 403) {
        server.use(http.get("*/api/v1/stock/items", () => refuse(403, "forbidden", "No")));
      }
      return answer();
    });
    await user.click(card("Johnnie Walker Black").getByRole("button", { name: "Log waste" }));
    await user.type(field("How many ml?"), "40");
    await user.click(pick("Expired"));
    await user.click(press("Log waste"));
    await alertText(message);
    expect(field("How many ml?")).toHaveValue("40");
    expect(pick("Expired")).toBeChecked();
    expect(screen.queryByRole("article", { hidden: true })).toBeNull();
  });
});

describe("Receive", () => {
  it("adds the packs as base units (Case of beer delivered)", async () => {
    const { user, sent } = await show([BEER]);
    await user.click(card("St. George").getByRole("button", { name: "Receive" }));
    expect(sheet().getByText("1 case is 24 pieces")).toBeVisible();
    await user.type(field("How many cases?"), "1");
    await user.type(field("Note (optional)"), "Invoice 12");
    await user.click(press("Save delivery"));
    await closed();
    expect(sent).toMatchObject([
      { what: "receipts", body: { quantity: 1, in: "packs", note: "Invoice 12" } },
    ]);
    expect(card("St. George").getByText("24 pieces")).toBeVisible();
    expect(card("St. George").getByText("Received 24 pieces")).toBeVisible();
  });
});

describe("Count", () => {
  const openCount = async (name: string, user: ReturnType<typeof userEvent.setup>) =>
    user.click(card(name).getByRole("button", { name: "Count" }));
  const moved = () =>
    refuse(409, "conflict", "Stock moved while you counted", {
      reason: "moved_since_read",
      onHand: 8_640,
    });

  it("corrects what is on hand, once it knows why (Count finds less than expected)", async () => {
    const { user, sent } = await show([DRAFT]);
    await openCount("Habesha draft", user);
    await user.type(field("Amount found (ml)"), "8700");
    expect(sheet().getByText("That is 8,700 ml: 500 ml less than expected")).toBeVisible();
    await user.click(press("Save count"));
    expect(field("Why does the count differ?")).toHaveFocus();
    await user.type(field("Why does the count differ?"), "Keg line flushed");
    await user.click(press("Save count"));
    await closed();
    expect(sent).toMatchObject([
      { body: { counted: 8_700, onHandSeen: 9_200, reason: "Keg line flushed" } },
    ]);
    expect(card("Habesha draft").getByText("Counted. Corrected by -500 ml")).toBeVisible();
    expect(card("Habesha draft").getByText("Counted Thu 31 Dec, 12:30")).toBeVisible();
  });

  it("asks for no reason when it matches, in bottles and the rest (Count matches)", async () => {
    const { user, sent } = await show([{ ...WHISKY, countedAt: null }]);
    expect(card("Johnnie Walker Black").getByText("Never counted")).toBeVisible();
    await openCount("Johnnie Walker Black", user);
    await user.type(field("Full bottles"), "5");
    await user.type(field("And ml"), "410");
    expect(sheet().queryByRole("textbox", { name: "Why does the count differ?" })).toBeNull();
    await user.click(press("Save count"));
    await closed();
    expect(sent.map(({ body }) => body)).toEqual([{ counted: 4_160, onHandSeen: 4_160 }]);
    expect(card("Johnnie Walker Black").getByText("Counted, and it matches")).toBeVisible();
    expect(card("Johnnie Walker Black").queryByText("Never counted")).toBeNull();
  });

  it("saves over stock that moved only on a yes, as a new request (Count during service)", async () => {
    const { user, sent, refusals, change } = await show([DRAFT]);
    await openCount("Habesha draft", user);
    await user.type(field("Amount found (ml)"), "8700");
    await user.type(field("Why does the count differ?"), "Keg line flushed");
    refusals.push(() => {
      change("Habesha draft", { onHand: 8_640 });
      return moved();
    });
    await user.click(press("Save count"));
    expect(
      await sheet().findByText(
        "Stock moved while you counted: it is now 8,640 ml. Save your count anyway?",
      ),
    ).toHaveFocus();
    expect(sent).toHaveLength(1);
    // The reason may be put right without losing the question.
    await user.type(field("Why does the count differ?"), " twice");
    await user.click(press("Save anyway"));
    await closed();
    expect(sent.map(({ body }) => body)).toEqual([
      { counted: 8_700, onHandSeen: 9_200, reason: "Keg line flushed" },
      { counted: 8_700, onHandSeen: 8_640, reason: "Keg line flushed twice" },
    ]);
    expect(sent[1]!.key).not.toBe(sent[0]!.key);
    expect(card("Habesha draft").getByText("8,700 ml")).toBeVisible();
  });

  it("counts again from the new amount instead", async () => {
    const { user, sent, refusals } = await show([DRAFT]);
    await openCount("Habesha draft", user);
    await user.type(field("Amount found (ml)"), "9200");
    refusals.push(moved);
    await user.click(press("Save count"));
    // It matched before; now it differs, so it needs a reason too.
    expect(
      await sheet().findByRole("textbox", { name: "Why does the count differ?" }),
    ).toBeVisible();
    await user.click(press("Save anyway"));
    expect(sheet().getByText("Enter why the count differs")).toBeVisible();
    expect(sent).toHaveLength(1);
    await user.click(press("Count again"));
    expect(field("Amount found (ml)")).toHaveValue("");
    await user.type(field("Amount found (ml)"), "8640");
    expect(sheet().getByText("That is 8,640 ml, as expected")).toBeVisible();
    await user.click(press("Save count"));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.body).toEqual({ counted: 8_640, onHandSeen: 8_640 });
  });

  it("starts from the amount shown when it was opened, whatever the list says since", async () => {
    const { user, sent, change } = await show([DRAFT, WHISKY]);
    await openCount("Habesha draft", user);
    change("Habesha draft", { onHand: 9_000 });
    window.dispatchEvent(new Event("visibilitychange"));
    await user.type(field("Amount found (ml)"), "9200");
    await user.click(press("Save count"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toEqual({ counted: 9_200, onHandSeen: 9_200 });
  });
});
