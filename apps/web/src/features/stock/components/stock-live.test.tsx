import type { StockItem, StockMovement } from "@waldo/api-client";
import type { RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import type { ConnectionState } from "@waldo/realtime";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN_URL, useLiveRefresh } from "@/shared/live-refresh.client";
import { createStockBook, movementOf, stockOf } from "../testing/stock-api";
import { StockList } from "./stock-list.client";

/**
 * The stock screen under the staff frame's one listener (FEATURE-0908, task
 * 8.4; ARCH-007 §7): what a signal from someone else's hand changes, and what
 * it leaves as it was.
 */

vi.mock("next/navigation", async () => {
  const address = await import("../testing/address");
  // Next writes the address again when it redraws the page, without what others keep there.
  const router = {
    refresh: () => window.history.replaceState({ __NA: true }, "", window.location.href),
  };
  return { ...address, useRouter: () => router };
});

/** The stream, as the test drives it. */
const stream = vi.hoisted(() => ({
  state: undefined as ((state: ConnectionState) => void) | undefined,
  signal: undefined as ((topic: RealtimeTopic, event: RealtimeEvent) => void) | undefined,
}));
vi.mock("@waldo/realtime/sse-browser", () => ({
  createSseSubscriber: () => ({
    subscribe: (
      _topics: readonly RealtimeTopic[],
      onEvent: (topic: RealtimeTopic, event: RealtimeEvent) => void,
      onState: (state: ConnectionState) => void,
    ) => {
      stream.state = onState;
      stream.signal = onEvent;
      return () => {};
    },
  }),
}));

beforeEach(() => {
  window.history.replaceState({ first: true }, "", "/stock");
  stream.state = undefined;
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", (...args: Parameters<typeof fetch>) =>
    args[0] === TOKEN_URL
      ? Promise.resolve(Response.json({ transport: "sse", token: "t" }))
      : real(...args),
  );
});
afterEach(() => vi.unstubAllGlobals());

const RIGHTS = {
  wasteStations: ["bar", "kitchen"] as const,
  receives: true,
  counts: true,
  manages: true,
};

function Screen() {
  useLiveRefresh(["bar"]);
  return <StockList stations={["bar", "kitchen"]} may={RIGHTS} timeZone="Africa/Addis_Ababa" />;
}

const CAMPARI = stockOf("Campari");
const GIN = stockOf("Gin");

async function show(items: StockItem[], history: Record<string, StockMovement[]> = {}) {
  const book = createStockBook(items, history);
  const asked: string[] = [];
  server.use(
    http.get("*/api/v1/stock/*", ({ request }) => {
      asked.push(new URL(request.url).pathname);
    }),
    ...book.handlers,
  );
  renderWithProviders(<Screen />);
  await screen.findByRole("article", { name: items[0]!.name });
  await waitFor(() => expect(stream.state).toBeDefined());
  act(() => stream.state!("connected"));
  return { ...book, asked, user: userEvent.setup() };
}

const signal = () =>
  act(() => stream.signal!("bar", { type: "stock.changed", id: "stock-Campari" }));
const card = (name: string) => within(screen.getByRole("article", { name }));
const cardNames = () =>
  screen.getAllByRole("article").map((one) => within(one).getByRole("heading").textContent);
const sheet = () => within(screen.getByRole("dialog"));
const press = (name: string) => sheet().getByRole("button", { name });
const field = (name: string) => sheet().getByRole("textbox", { name });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const rows = () =>
  within(sheet().getByRole("list", { name: "Movements" }))
    .getAllByRole("listitem")
    .map((row) => row.textContent);
/** The history follows at its own pace: at most once every 3 seconds. */
const PACED = { timeout: 5_000 };

describe("the list", () => {
  it("shows what someone else used, without a reload (Stock screen updates live)", async () => {
    const { move } = await show([CAMPARI, GIN]);
    move("Campari", 560);
    signal();
    expect(await card("Campari").findByText("940 ml")).toBeVisible();
    expect(card("Gin").getByText("1,500 ml")).toBeVisible();
  });

  it("keeps the search, the chip and the focus while the cards change places", async () => {
    const { user, change } = await show([CAMPARI, GIN, stockOf("Gin, dry")]);
    const search = screen.getByRole("searchbox", { name: "Search the stock" });
    await user.type(search, "gin");
    await user.click(screen.getByRole("button", { name: /^Spirits/ }));
    const waste = card("Gin").getByRole("button", { name: "Log waste" });
    waste.focus();
    change("Gin, dry", { onHand: 100 });
    // The API lists low items first.
    server.use(
      http.get("*/api/v1/stock/items", () => {
        const dry = { ...stockOf("Gin, dry"), onHand: 100, low: true, packs: null };
        return HttpResponse.json({
          data: { day: null, neverCounted: 0, items: [dry, CAMPARI, GIN] },
        });
      }),
    );
    signal();
    await waitFor(() => expect(cardNames()).toEqual(["Gin, dry", "Gin"]));
    expect(search).toHaveValue("gin");
    expect(screen.getByRole("button", { name: /^Spirits/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(waste).toHaveFocus();
  });

  it("catches up once a lost connection is back", async () => {
    const { move } = await show([CAMPARI]);
    act(() => stream.state!("disconnected"));
    move("Campari", 500);
    act(() => stream.state!("connected"));
    expect(await card("Campari").findByText("1,000 ml")).toBeVisible();
  });
});

describe("an open form", () => {
  it.each([
    ["Log waste", "How many ml?"],
    ["Receive", "How many bottles?"],
  ])("keeps what was typed: %s", async (form, label) => {
    const { user, move } = await show([CAMPARI]);
    await user.click(card("Campari").getByRole("button", { name: form }));
    const amount = field(label);
    await user.type(amount, "3");
    move("Campari", 500);
    signal();
    expect(await sheet().findByText("Campari, 1,000 ml on hand")).toBeVisible();
    expect(amount).toHaveValue("3");
    expect(amount).toHaveFocus();
  });

  it("keeps the amount a count started from", async () => {
    const { user, move, sent } = await show([CAMPARI]);
    await user.click(card("Campari").getByRole("button", { name: "Count" }));
    await user.type(field("Full bottles"), "2");
    move("Campari", 500);
    signal();
    // The list behind it follows.
    await waitFor(() => expect(document.querySelector("article")).toHaveTextContent("1,000 ml"));
    expect(sheet().getByText(/Expected on hand/)).toHaveTextContent("2 bottles");
    expect(field("Full bottles")).toHaveValue("2");
    await user.click(press("Save count"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toMatchObject({ counted: 1_500, onHandSeen: 1_500 });
  });

  it("keeps an edit of the item, and the focus in it", async () => {
    const { user, change } = await show([CAMPARI]);
    await user.click(screen.getByRole("link", { name: "Campari" }));
    await user.click(await sheet().findByRole("button", { name: "Edit" }));
    const name = field("Name");
    await user.clear(name);
    await user.type(name, "Campari 1 l");
    change("Campari", { onHand: 700, category: "Aperitifs", version: 1 });
    signal();
    await waitFor(() =>
      expect(sheet().getByLabelText("Category (optional)")).toHaveValue("Aperitifs"),
    );
    expect(name).toHaveValue("Campari 1 l");
    expect(name).toHaveFocus();
  });

  it("stays when its item leaves the list, with the last amount, and gives the focus back above it", async () => {
    const { user, move, change } = await show([CAMPARI, GIN]);
    await user.click(card("Campari").getByRole("button", { name: "Log waste" }));
    await user.type(field("How many ml?"), "1");
    move("Campari", 500);
    signal();
    expect(await sheet().findByText("Campari, 1,000 ml on hand")).toBeVisible();
    change("Campari", { archivedAt: "2026-12-31T09:30:00.000Z" });
    signal();
    await waitFor(() => expect(document.querySelectorAll("article")).toHaveLength(1));
    expect(sheet().getByText("Campari, 1,000 ml on hand")).toBeVisible();
    expect(field("How many ml?")).toHaveValue("1");
    await user.click(press("Cancel"));
    await closed();
    await waitFor(() => expect(document.activeElement?.tagName).toBe("OUTPUT"));
  });
});

describe("the open item", () => {
  it("shows the lower amount at once, and the movement in its history", async () => {
    const { user, move } = await show([CAMPARI], { Campari: [movementOf(1)] });
    await user.click(screen.getByRole("link", { name: "Campari" }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    move("Campari", 560);
    signal();
    expect(await sheet().findByText(/940 ml/)).toBeVisible();
    await waitFor(() => expect(rows()).toHaveLength(2), PACED);
    expect(rows()[0]).toContain("940 ml after");
  });

  it("says that it was archived meanwhile, and closes to the list", async () => {
    const { user, change } = await show([CAMPARI, GIN]);
    await user.click(screen.getByRole("link", { name: "Campari" }));
    await screen.findByRole("dialog", { name: "Campari" });
    change("Campari", { archivedAt: "2026-12-31T09:30:00.000Z" });
    signal();
    expect(await sheet().findByText(/This item is archived/)).toBeVisible();
    await user.click(press("Close"));
    await closed();
    await waitFor(() => expect(document.activeElement?.tagName).toBe("OUTPUT"));
  });

  it("still goes back over its own step after the page was redrawn", async () => {
    const { user, move } = await show([CAMPARI]);
    await user.click(screen.getByRole("link", { name: "Campari" }));
    await screen.findByRole("dialog", { name: "Campari" });
    move("Campari", 560);
    signal();
    await waitFor(() => expect(window.history.state).toEqual({ __NA: true }));
    await user.click(press("Close"));
    await closed();
    expect(window.location.search).toBe("");
    // The list's own step, not the item's with another address.
    expect(window.history.state).toEqual({ first: true });
  });
});

describe("a history with several pages", () => {
  const LONG = () => Array.from({ length: 120 }, (_, index) => movementOf(120 - index));

  it("keeps them, each row once, and reads them once for many signals", async () => {
    const { user, move, asked } = await show([CAMPARI], { Campari: LONG() });
    await user.click(screen.getByRole("link", { name: "Campari" }));
    await waitFor(() => expect(rows()).toHaveLength(50));
    await user.click(press("Load more"));
    await waitFor(() => expect(rows()).toHaveLength(100));
    const focused = document.activeElement;
    expect(focused?.tagName).toBe("LI");
    asked.length = 0;
    for (const quantity of [10, 20, 30]) {
      move("Campari", quantity);
      signal();
      await act(() => delay(150));
    }
    await waitFor(() => expect(rows()[0]).toContain("-30 ml"), PACED);
    expect(rows()).toHaveLength(100);
    expect(new Set(rows()).size).toBe(100);
    expect(focused).toHaveFocus();
    // One read of its two pages, while the amounts were read on each signal.
    expect(asked.filter((path) => path.endsWith("/movements"))).toHaveLength(2);
    expect(asked.filter((path) => path.endsWith("/items")).length).toBeGreaterThan(1);
  }, 10_000);

  it("brings the page that was asked for, whatever is signalled meanwhile", async () => {
    const { user, move, handlers } = await show([CAMPARI], { Campari: LONG() });
    await user.click(screen.getByRole("link", { name: "Campari" }));
    await waitFor(() => expect(rows()).toHaveLength(50));
    server.use(
      http.get("*/api/v1/stock/items/:id/movements", async () => {
        await delay(500);
      }),
      ...handlers,
    );
    await user.click(press("Load more"));
    move("Campari", 10);
    signal();
    await waitFor(() => expect(rows()).toHaveLength(100));
    expect(new Set(rows()).size).toBe(100);
    // The movement signalled during it is read after it.
    await waitFor(() => expect(rows()[0]).toContain("-10 ml"), PACED);
    expect(rows()).toHaveLength(100);
  }, 10_000);

  it("reads the history again when the page asked for stopped a read", async () => {
    const { user, move, asked, handlers } = await show([CAMPARI], { Campari: LONG() });
    await user.click(screen.getByRole("link", { name: "Campari" }));
    await waitFor(() => expect(rows()).toHaveLength(50));
    asked.length = 0;
    const slow = vi.fn(async () => {
      await delay(400);
    });
    server.use(http.get("*/api/v1/stock/items/:id/movements", slow), ...handlers);
    move("Campari", 10);
    signal();
    // The read for the signal is under way.
    await waitFor(() => expect(slow).toHaveBeenCalledTimes(1), PACED);
    await user.click(press("Load more"));
    await waitFor(() => expect(rows()).toHaveLength(100), PACED);
    await waitFor(() => expect(rows()[0]).toContain("-10 ml"), PACED);
    expect(new Set(rows()).size).toBe(100);
  }, 12_000);
});
