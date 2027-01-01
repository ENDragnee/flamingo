import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { OrderableMenu } from "@/features/menu";
import {
  approvedRound,
  BEER,
  createBillHandlers,
  lineOf,
  MOJITO,
  roundOf,
  TIBS,
} from "../testing/bill-api";
import { ABEL, ME } from "../testing/floor-api";
import { BillDetails } from "./bill-details.client";

// The menu slice also exports a server component; nothing here reads the session.
vi.mock("@/server/staff", () => ({}));

const FLOOR = { path: "/floor", label: "Back to the floor" };

/** Stands in for the payments slice: says whether there is something to pay. */
const Payment = ({ billId, payable }: { billId: string; payable: boolean }) => (
  <p data-testid="payment">{`${billId}: ${payable ? "payable" : "not payable"}`}</p>
);

/** And this for void: says which bill it would void. */
const Void = ({ bill, name }: { bill: { id: string }; name: string }) => (
  <p data-testid="void">{`${bill.id}: ${name}`}</p>
);

function show(
  bill: Parameters<typeof createBillHandlers>[0] = {},
  id = "bill-1",
  takesPayment: "any" | "own" | null = "own",
  voidsBills = false,
) {
  const api = createBillHandlers(bill);
  server.use(...api.handlers);
  const { queryClient } = renderWithProviders(
    <BillDetails
      billId={id}
      staffId={ME.id}
      takesPayment={takesPayment}
      approvesDiscounts={false}
      chargesRooms={false}
      voidsBills={voidsBills}
      timeZone="Africa/Addis_Ababa"
      back={FLOOR}
      Menu={OrderableMenu}
      Payment={Payment}
      Void={Void}
    />,
  );
  /** What a live signal does. */
  const refresh = () => queryClient.invalidateQueries();
  return { ...api, refresh, user: userEvent.setup() };
}

const button = (name: string | RegExp) => screen.findByRole("button", { name });
const region = (name: string) => screen.findByRole("region", { name });
const current = () => region("Current round");
const inDraft = async () =>
  within(await current())
    .queryAllByRole("status")
    .filter((one) => one.getAttribute("aria-label")?.startsWith("Quantity of"))
    .map((one) => `${one.textContent}× ${one.getAttribute("aria-label")!.slice(12)}`);
const round = (seq: number) => screen.findByRole("article", { name: `Round ${seq}` });
const sendButton = () => button("Send to cashier");

describe("BillDetails", () => {
  it("shows the bill, its total, what is not approved yet, and the way back", async () => {
    show({
      rounds: [
        roundOf(1, "approved", [lineOf(MOJITO, { quantity: 2 })]),
        roundOf(2, "pending", [lineOf(TIBS)]),
      ],
    });
    const bill = await region("Bill");
    expect(bill).toHaveTextContent("V1");
    expect(bill).toHaveTextContent("Bill #1042 · Your bill");
    expect(bill).toHaveTextContent("Total760.00 ETB");
    expect(bill).toHaveTextContent("Not yet approved420.00 ETB");
    expect(
      within(bill)
        .getAllByRole("listitem")
        .map((one) => one.textContent),
    ).toEqual(["Round 1: Approved", "Round 2: Awaiting cashier"]);
    expect(screen.getByRole("link", { name: "Back to the floor" })).toHaveAttribute(
      "href",
      "/floor",
    );
  });

  it("shows every sent round with its status, newest first, with nothing to change", async () => {
    show({
      rounds: [
        roundOf(1, "served", [lineOf(MOJITO)]),
        roundOf(2, "approved", [lineOf(TIBS, { note: "well done" })]),
        roundOf(3, "pending", [lineOf(BEER)]),
      ],
    });
    const rounds = await region("Rounds");
    const cards = within(rounds).getAllByRole("article");
    expect(cards.map((card) => within(card).getByRole("heading").textContent)).toEqual([
      "Round 3",
      "Round 2",
      "Round 1",
    ]);
    expect(cards[0]).toHaveTextContent("Awaiting cashier");
    expect(cards[0]).toHaveTextContent("Sent 5 min ago");
    expect(cards[1]).toHaveTextContent("Approved");
    expect(cards[1]).toHaveTextContent("well done");
    expect(cards[2]).toHaveTextContent("Served");
    expect(within(rounds).queryByRole("button")).not.toBeInTheDocument();
  });

  it("is read-only for anyone but the owner, draft included", async () => {
    show({
      owner: ABEL,
      rounds: [
        roundOf(1, "rejected", [lineOf(TIBS)], { rejectReason: "wrong_table" }),
        roundOf(2, "draft", [lineOf(MOJITO)]),
      ],
    });
    expect(await region("Bill")).toHaveTextContent("Abel Tesfaye");
    expect(await region("Bill")).toHaveTextContent("Only Abel Tesfaye can change this bill.");
    expect(await round(1)).toHaveTextContent("Wrong table");
    expect(await round(2)).toHaveTextContent("Not sent");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("turns read-only when the bill is closed while it is open here", async () => {
    const { bill, refresh } = show({ rounds: [roundOf(1, "approved", [lineOf(MOJITO)])] });
    await sendButton();
    bill.status = "paid";
    await refresh();
    expect(await screen.findByText("This bill is paid and closed.")).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers payment to whoever may take it, once something was ordered", async () => {
    const ordered = [roundOf(1, "approved", [lineOf(MOJITO)])];
    const { bill, refresh } = show({ rounds: [] });
    expect(await screen.findByTestId("payment")).toHaveTextContent("bill-1: not payable");
    bill.rounds.push(...ordered);
    await refresh();
    await waitFor(() => expect(screen.getByTestId("payment")).toHaveTextContent("bill-1: payable"));
    // It stays to say what was paid.
    bill.status = "paid";
    await refresh();
    await waitFor(() => expect(screen.getByTestId("payment")).toHaveTextContent("not payable"));
  });

  it("offers a waiter no payment on someone else's bill", async () => {
    show({ owner: ABEL, rounds: [roundOf(1, "served", [lineOf(MOJITO)])] });
    await region("Bill");
    expect(screen.queryByTestId("payment")).not.toBeInTheDocument();
  });

  it("offers admin payment on any bill", async () => {
    show({ owner: ABEL, rounds: [roundOf(1, "served", [lineOf(MOJITO)])] }, "bill-1", "any");
    expect(await screen.findByTestId("payment")).toHaveTextContent("bill-1: payable");
  });

  it("offers void to whoever may, on a bill they take no payment on", async () => {
    show({ owner: ABEL, rounds: [] }, "bill-1", null, true);
    expect(await screen.findByTestId("void")).toHaveTextContent(/^bill-1: \S+/);
    expect(screen.queryByTestId("payment")).not.toBeInTheDocument();
  });

  it("offers void to nobody else, on their own bill either", async () => {
    show();
    await region("Bill");
    expect(screen.queryByTestId("void")).not.toBeInTheDocument();
  });

  it("goes by its table once a tab was moved there", async () => {
    const { bill, refresh } = show({ kind: "tab", table: null, tabName: "Yonas" });
    expect(await screen.findByRole("heading", { name: "Yonas" })).toBeVisible();
    Object.assign(bill, { kind: "table", table: { id: "table-L2", label: "L2" } });
    await refresh();
    expect(await screen.findByRole("heading", { name: "L2" })).toBeVisible();
  });

  it("says when there is no such bill, and when it can't be read", async () => {
    show({}, "bill-9");
    expect(await screen.findByRole("alert")).toHaveTextContent("There is no such bill.");
  });

  it("says when the bill can't be read", async () => {
    createBillHandlers();
    server.use(http.get("*/api/v1/bills/:id", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(
      <BillDetails
        billId="bill-1"
        staffId={ME.id}
        takesPayment="own"
        approvesDiscounts={false}
        chargesRooms={false}
        voidsBills={false}
        timeZone="Africa/Addis_Ababa"
        back={FLOOR}
        Menu={OrderableMenu}
        Payment={Payment}
        Void={Void}
      />,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the bill");
  });
});

describe("the draft", () => {
  it("adds two Mojitos and takes one away again", async () => {
    const { user, draftLines } = show();
    const add = await button("Add one Mojito");
    await user.click(add);
    await user.click(add);
    await user.click(await button("Remove one Mojito"));
    expect(await inDraft()).toEqual(["1× Mojito"]);
    await waitFor(() => expect(draftLines()).toEqual(["1× Mojito"]));
    expect(await current()).toHaveTextContent("Not sent");
    expect(await current()).toHaveTextContent("Subtotal380.00 ETB");
  });

  it("keeps every one of many quick taps, and joins them into few requests", async () => {
    const { draftLines, received, handlers } = show();
    server.use(
      http.all("*/api/v1/bills/*", async () => {
        await delay(20);
      }),
      ...handlers,
    );
    const add = await button("Add one Mojito");
    // Before React draws anything in between.
    for (let tap = 0; tap < 7; tap += 1) add.click();
    (await button("Add one Tibs")).click();
    // Until the taps are drawn there is none to take away, and the button is off.
    const fewer = await button("Remove one Mojito");
    await waitFor(() => expect(fewer).toBeEnabled());
    fewer.click();
    await waitFor(() => expect(draftLines()).toEqual(["6× Mojito", "1× Tibs"]));
    expect(await inDraft()).toEqual(["6× Mojito", "1× Tibs"]);
    expect(received.length).toBeLessThanOrEqual(4);
  });

  it("never shows a count that was not asked for while the taps are saved", async () => {
    const { draftLines, handlers } = show();
    server.use(
      http.all("*/api/v1/bills/*", async () => {
        await delay(20);
      }),
      ...handlers,
    );
    const add = await button("Add one Mojito");
    const count = screen.getByRole("status", { name: "Mojito in the round" });
    // At 0 the minus is off, so a count that falls back for a moment loses a tap.
    const shown: string[] = [];
    const watcher = new MutationObserver(() => shown.push(count.textContent));
    watcher.observe(count, { characterData: true, childList: true, subtree: true });

    for (let tap = 0; tap < 3; tap += 1) add.click();
    await waitFor(() => expect(draftLines()).toEqual(["3× Mojito"]));
    // The answer is drawn, and the bill read again after it.
    await delay(150);
    watcher.disconnect();
    expect(new Set(shown)).toEqual(new Set(["3"]));
  });

  it("removes the draft with its last line", async () => {
    const { user, bill } = show({ rounds: [roundOf(1, "draft", [lineOf(MOJITO)])] });
    await user.click(await button("One fewer Mojito"));
    expect(await screen.findByText("Tap + on an item to add it.")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Current round" })).toHaveFocus();
    await waitFor(() => expect(bill.rounds).toEqual([]));
    expect(await sendButton()).toHaveAttribute("aria-disabled", "true");
  });

  it("adds an item again that is still being removed", async () => {
    const { draftLines } = show({ rounds: [roundOf(1, "draft", [lineOf(MOJITO), lineOf(TIBS)])] });
    (await button("Remove Mojito")).click();
    (await button("Add one Mojito")).click();
    await waitFor(() => expect(draftLines()).toHaveLength(2));
    expect(new Set(await inDraft())).toEqual(new Set(["1× Mojito", "1× Tibs"]));
  });

  it("saves a note, and lowers the line without one from the menu first", async () => {
    const { user, draftLines } = show({
      rounds: [roundOf(1, "draft", [lineOf(MOJITO, { quantity: 1 })])],
    });
    await user.click(await button("Add note Mojito"));
    expect(screen.getByLabelText("Note for Mojito")).toHaveFocus();
    await user.type(screen.getByLabelText("Note for Mojito"), " no ice {Enter}");
    expect(await button("Edit note Mojito, no ice")).toHaveFocus();
    // The menu adds the serve without a note, on a line of its own.
    const add = await button("Add one Mojito");
    await user.click(add);
    await user.click(add);
    await waitFor(() => expect(draftLines()).toEqual(["1× Mojito (no ice)", "2× Mojito"]));
    expect(screen.getByRole("status", { name: "Mojito in the round" })).toHaveTextContent("3");

    const fewer = await button("Remove one Mojito");
    await user.click(fewer);
    await user.click(fewer);
    await waitFor(() => expect(draftLines()).toEqual(["1× Mojito (no ice)"]));
    await user.click(fewer);
    await waitFor(() => expect(draftLines()).toBeNull());
  });

  it("joins two lines of a serve once their notes are the same", async () => {
    const { user, draftLines } = show({
      rounds: [roundOf(1, "draft", [lineOf(MOJITO), lineOf(MOJITO, { note: "no ice" })])],
    });
    await user.click(await button("Edit note Mojito, no ice"));
    await user.clear(screen.getByLabelText("Note for Mojito"));
    await user.click(await button("Save note"));
    await waitFor(() => expect(draftLines()).toEqual(["2× Mojito"]));
  });

  it("undoes only what the server refuses, and says why", async () => {
    const { user, menu, draftLines } = show();
    const add = await button("Add one Mojito");
    menu.find(({ name }) => name === "Mojito")!.soldOut = true;
    await user.click(add);
    await user.click(await button("Add one Tibs"));
    expect(await screen.findByText("Mojito is sold out")).toBeVisible();
    await waitFor(() => expect(draftLines()).toEqual(["1× Tibs"]));
    expect(await inDraft()).toEqual(["1× Tibs"]);
    expect(screen.getByText("Mojito is sold out")).toBeVisible();
  });

  it("says when none is left for an old screen's tap, and the menu catches up", async () => {
    const { user, left, draftLines } = show();
    const add = await button("Add one Mojito");
    // The last one is poured, and this screen has not heard of it.
    left["serve-Mojito-Regular"] = 0;
    await user.click(add);
    expect(await screen.findByText("Mojito, Regular: none left in stock")).toBeVisible();
    expect(await screen.findByText("None left")).toBeVisible();
    expect(add).toBeDisabled();
    expect(await inDraft()).toEqual([]);
    expect(draftLines()).toBeNull();
  });

  it.each(["lost", "unmade"] as const)(
    "counts a tap once when its answer never came (%s)",
    async (fate) => {
      const { user, next, draftLines } = show();
      next.answer = fate;
      await user.click(await button("Add one Mojito"));
      expect(await screen.findByText(/The last changes are not saved yet/)).toBeVisible();
      // Nothing tapped is forgotten meanwhile.
      expect(await inDraft()).toEqual(["1× Mojito"]);
      await user.click(await button("Save again"));
      await waitFor(() =>
        expect(screen.queryByText(/The last changes are not saved yet/)).not.toBeInTheDocument(),
      );
      await waitFor(() => expect(draftLines()).toEqual(["1× Mojito"]));
      expect(await inDraft()).toEqual(["1× Mojito"]);
    },
  );
});

describe("sending", () => {
  it("sends the round, with the taps just before it, and locks it", async () => {
    const { bill, sendKeys } = show();
    (await button("Add one Mojito")).click();
    (await button("Add one Mojito")).click();
    // The button is still empty-handed until React draws, as a thumb would find it.
    await waitFor(async () => expect(await sendButton()).toHaveAttribute("aria-disabled", "false"));
    (await sendButton()).click();
    (await button(/^Send/)).click();
    expect(await screen.findByText("Round 1 was sent to the cashier.")).toBeVisible();
    expect(await round(1)).toHaveTextContent("Awaiting cashier");
    expect(await round(1)).toHaveTextContent("2× Mojito");
    expect(await region("Bill")).toHaveTextContent("Not yet approved760.00 ETB");
    expect(await inDraft()).toEqual([]);
    expect(bill.rounds).toHaveLength(1);
    expect(sendKeys).toHaveLength(1);
  });

  it("shows prices that changed, and sends at the new ones", async () => {
    const { user, menu, sendKeys } = show({ rounds: [roundOf(1, "draft", [lineOf(MOJITO)])] });
    const send = await sendButton();
    menu.find(({ name }) => name === "Mojito")!.serves[0]!.price = 40_000;
    await user.click(send);
    expect(await screen.findByText(/Prices changed since these were added/)).toBeVisible();
    const draft = await current();
    expect(draft).toHaveTextContent("Mojito: 380.00 ETB → 400.00 ETB");
    await waitFor(() => expect(draft).toHaveTextContent("Subtotal400.00 ETB"));
    await user.click(await sendButton());
    expect(await round(1)).toHaveTextContent("Awaiting cashier");
    expect(screen.queryByText(/Prices changed/)).not.toBeInTheDocument();
    // An answered send is over: the next is a new request.
    expect(new Set(sendKeys).size).toBe(2);
  });

  it("marks what is not available until it is removed, then sends the rest", async () => {
    const { user, menu } = show({
      rounds: [roundOf(1, "draft", [lineOf(MOJITO), lineOf(TIBS)])],
    });
    const send = await sendButton();
    menu.find(({ name }) => name === "Tibs")!.soldOut = true;
    await user.click(send);
    expect(await screen.findByText(/Not available any more/)).toBeVisible();
    expect(screen.getByText("Not available")).toBeVisible();
    await user.click(await button("Remove Tibs"));
    await waitFor(() =>
      expect(screen.queryByText(/Not available any more/)).not.toBeInTheDocument(),
    );
    await user.click(await sendButton());
    expect(await round(1)).toHaveTextContent("1× Mojito");
  });

  it("refuses a round whose serve ran out, and the menu catches up", async () => {
    const { user, left } = show({
      rounds: [roundOf(1, "draft", [lineOf(MOJITO), lineOf(TIBS)])],
    });
    const send = await sendButton();
    left["serve-Mojito-Regular"] = 0;
    await user.click(send);
    expect(await screen.findByText(/Not available any more/)).toBeVisible();
    expect(await screen.findByText("None left")).toBeVisible();
    expect(await button("Add one Mojito")).toBeDisabled();

    await user.click(await button("Remove one Mojito"));
    await waitFor(() =>
      expect(screen.queryByText(/Not available any more/)).not.toBeInTheDocument(),
    );
    await user.click(await sendButton());
    expect(await round(1)).toHaveTextContent("1× Tibs");
  });

  it("names the one serve of an item that ran out, not its others (None left at send)", async () => {
    const [small, large] = BEER.serves;
    const line = (serve: typeof small) =>
      lineOf(BEER, { serveId: serve!.id, serveName: serve!.name, unitPrice: serve!.price });
    const { user, left } = show({ rounds: [roundOf(1, "draft", [line(small), line(large)])] });
    const send = await sendButton();
    left[large!.id] = 0;
    await user.click(send);
    const told = (await screen.findByText(/Not available any more/)).closest("[role=alert]");
    expect(told).toHaveTextContent("Draft beer, 0.5 L");
    expect(told).not.toHaveTextContent("0.3 L");
    const marked = screen.getByText("Not available").closest("li");
    expect(marked).toHaveTextContent("Draft beer, 0.5 L");
  });

  it("sends again under the same key when no answer came", async () => {
    const { user, next, sendKeys } = show({ rounds: [roundOf(1, "draft", [lineOf(MOJITO)])] });
    next.answer = "unmade";
    await user.click(await sendButton());
    expect(await screen.findByText(/Can't reach the server/)).toBeVisible();
    await user.click(await sendButton());
    expect(await round(1)).toHaveTextContent("Awaiting cashier");
    expect(sendKeys).toHaveLength(2);
    expect(sendKeys[1]).toBe(sendKeys[0]);
  });

  it("shows a round that was sent after all, though its answer was lost", async () => {
    const { user, next } = show({ rounds: [roundOf(1, "draft", [lineOf(MOJITO)])] });
    next.answer = "lost";
    await user.click(await sendButton());
    expect(await round(1)).toHaveTextContent("Awaiting cashier");
    expect(await inDraft()).toEqual([]);
    expect(screen.queryByText(/Can't reach the server/)).not.toBeInTheDocument();
  });
});

describe("a rejected round", () => {
  const rejected = () =>
    roundOf(1, "rejected", [lineOf(TIBS)], {
      rejectReason: "other",
      rejectNote: "Which side dish?",
    });

  it("shows why it came back, and is edited and sent again", async () => {
    const { user, bill } = show({ rounds: [rejected()] });
    expect(await round(1)).toHaveTextContent("Sent back");
    expect(await round(1)).toHaveTextContent("OtherWhich side dish?");
    await user.click(await button("Edit round 1"));
    await waitFor(async () => expect(await inDraft()).toEqual(["1× Tibs"]));
    // Still in sight while it is edited.
    expect(await current()).toHaveTextContent("Which side dish?");
    expect(screen.getByRole("heading", { name: "Current round" })).toHaveFocus();

    await user.click(await button("Add note Tibs"));
    await user.type(screen.getByLabelText("Note for Tibs"), "with rice{Enter}");
    await user.click(await sendButton());
    expect(await round(1)).toHaveTextContent("Awaiting cashier");
    expect(await round(1)).toHaveTextContent("with rice");
    expect(screen.queryByText("Which side dish?")).not.toBeInTheDocument();
    expect(bill.rounds).toHaveLength(1);
  });

  it.each([
    ["was answered", null],
    ["went through, though its answer was lost", "lost"],
  ] as const)("is sent again unchanged after a send that %s", async (_, fate) => {
    const { user, bill, next, refresh, sendKeys } = show({
      rounds: [roundOf(1, "draft", [lineOf(TIBS)])],
    });
    next.answer = fate;
    await user.click(await sendButton());
    expect(await round(1)).toHaveTextContent("Awaiting cashier");

    // The cashier sends it back while the bill stays open here.
    const sent = bill.rounds[0]!;
    Object.assign(sent, { status: "rejected", rejectReason: "wrong_table" });
    sent.version += 1;
    await refresh();
    await user.click(await button("Edit round 1"));
    await waitFor(async () => expect(await inDraft()).toEqual(["1× Tibs"]));
    await user.click(await sendButton());

    await waitFor(() => expect(sendKeys).toHaveLength(2));
    expect(await round(1)).toHaveTextContent("Awaiting cashier");
    expect(bill.rounds[0]!.status).toBe("pending");
    expect(await inDraft()).toEqual([]);
    expect(sendKeys[1]).not.toBe(sendKeys[0]);
  });

  it("waits while another round is being made", async () => {
    const { user } = show({ rounds: [rejected(), roundOf(2, "draft", [lineOf(MOJITO)])] });
    await user.click(await button("Edit round 1"));
    expect(await screen.findByText("Send or clear the current round first")).toBeVisible();
    expect(await round(1)).toHaveTextContent("Sent back");
    expect(await inDraft()).toEqual(["1× Mojito"]);
  });

  it("is edited once when the answer was lost", async () => {
    const { user, next, received } = show({ rounds: [rejected()] });
    next.answer = "lost";
    await user.click(await button("Edit round 1"));
    await waitFor(async () => expect(await inDraft()).toEqual(["1× Tibs"]));
    expect(received).toEqual(["POST round-1/edit"]);
    expect(screen.queryByText(/Can't reach the server/)).not.toBeInTheDocument();
  });
});

describe("serving", () => {
  const ready = () => region("Ready to serve");
  const drinksAndFood = () =>
    approvedRound(1, [
      [MOJITO, "ready"],
      [TIBS, "queued"],
    ]);

  it("serves the drinks while the food is prepared, then the food", async () => {
    const { user, bill, refresh } = show({ rounds: [drinksAndFood()] });
    expect(await region("Bill")).toHaveTextContent("Round 1: Ready to serve");
    expect(within(await ready()).getAllByRole("article")).toHaveLength(1);
    expect(await ready()).toHaveTextContent("B-1Round 1 · ready 3 min ago1× Mojito");

    await user.click(await button("Mark served B-1"));
    expect(await screen.findByText("B-1 is served.")).toBeVisible();
    // The round is not served yet: the kitchen still prepares.
    await waitFor(async () => expect(await region("Bill")).toHaveTextContent("Round 1: Preparing"));
    const tickets = within(await round(1)).getByRole("list", { name: "Tickets of round 1" });
    expect(tickets).toHaveTextContent(/B-1Served.*Mojito.*K-1Preparing.*Tibs/);
    expect(screen.queryByRole("region", { name: "Ready to serve" })).not.toBeInTheDocument();

    bill.rounds[0]!.tickets[1]!.status = "ready";
    await refresh();
    await user.click(await button("Mark served K-1"));
    expect(await screen.findByText("K-1 is served.")).toBeVisible();
    await waitFor(async () => expect(await round(1)).not.toHaveTextContent("Preparing"));
    expect(bill.rounds[0]!.status).toBe("served");
    expect(within(await region("Bill")).queryByText(/^Round 1/)).not.toBeInTheDocument();
  });

  it("serves a ticket once, however often it is tapped", async () => {
    const { received, handlers } = show({ rounds: [drinksAndFood()] });
    server.use(
      http.post("*/api/v1/tickets/*", async () => {
        await delay(100);
      }),
      ...handlers,
    );
    const mark = await button("Mark served B-1");
    // Twice before React draws anything, and once while it is being sent.
    mark.click();
    mark.click();
    (await button("Marking served… B-1")).click();
    expect(await screen.findByText("B-1 is served.")).toBeVisible();
    expect(received).toEqual(["POST ticket-B-1/served"]);
  });

  it("offers nothing to anyone but the owner, who can also serve a paid bill", async () => {
    const { bill, refresh, user } = show({ status: "paid", rounds: [drinksAndFood()] });
    await user.click(await button("Mark served B-1"));
    expect(await screen.findByText("B-1 is served.")).toBeVisible();
    bill.owner = ABEL;
    bill.rounds[0]!.tickets[1]!.status = "ready";
    await refresh();
    await waitFor(async () => expect(await round(1)).toHaveTextContent("K-1Ready to serve"));
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("says when the ticket was already handled, and shows how it is now", async () => {
    const { user, bill } = show({ rounds: [drinksAndFood()] });
    const mark = await button("Mark served B-1");
    bill.rounds[0]!.tickets[0]!.status = "served";
    await user.click(mark);
    expect(await screen.findByText("B-1: This ticket was already handled.")).toBeVisible();
    await waitFor(() => expect(mark).not.toBeInTheDocument());
  });

  it("shows no serve button for a voided bill's cancelled tickets", async () => {
    show({ status: "voided", rounds: [approvedRound(1, [[MOJITO, "cancelled"]])] });
    expect(await round(1)).toHaveTextContent("Cancelled");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("can be tapped again after a tap that never reached the server", async () => {
    const { user, next, bill } = show({ rounds: [drinksAndFood()] });
    next.answer = "unmade";
    await user.click(await button("Mark served B-1"));
    expect(await screen.findByText(/Can't reach the server/)).toBeVisible();
    await user.click(await button("Mark served B-1"));
    expect(await screen.findByText("B-1 is served.")).toBeVisible();
    expect(bill.rounds[0]!.tickets[0]!.status).toBe("served");
  });

  it("shows a ticket that was served after all, though its answer was lost", async () => {
    const { user, next, received } = show({ rounds: [drinksAndFood()] });
    next.answer = "lost";
    await user.click(await button("Mark served B-1"));
    await waitFor(async () => expect(await round(1)).toHaveTextContent("B-1Served"));
    expect(screen.queryByRole("region", { name: "Ready to serve" })).not.toBeInTheDocument();
    expect(received).toHaveLength(1);
  });
});
