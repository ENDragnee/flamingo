import type { BillView } from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { patch, signedInStaff } from "./helpers";
import { put } from "./menu-helpers";
import {
  call,
  dataOf,
  errorOf,
  listen,
  menuItem,
  openBill,
  openDay,
  openTab,
} from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * Rounds (FEATURE-0303, tasks 3.1 to 3.4; table-service spec; EPIC-03/D4,
 * D9) through the mounted `/api` route, against a real database. Approval
 * is FEATURE-0304's, so a rejection is written straight to the database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "rounds-boss@example.et");
const cashier = await signedInStaff("cashier", "rounds-cashier@example.et");
const waiter = await signedInStaff("waiter", "rounds-waiter@example.et");
const other = await signedInStaff("waiter", "rounds-other@example.et");
const bartender = await signedInStaff("bartender", "rounds-bar@example.et");
await openDay(cashier.cookie);

const mojito = await menuItem(admin.cookie, "Mojito", "bar", 25_000);
const tibs = await menuItem(admin.cookie, "Tibs", "kitchen", 45_000);
const kitfo = await menuItem(admin.cookie, "Kitfo", "kitchen", 52_000);
const lounge = await addSection("Lounge", admin.cookie);
const table = async (label: string) => addTable(lounge.id, label, admin.cookie);

const add = (
  billId: string,
  serveId: string,
  quantity = 1,
  cookie = waiter.cookie,
  note?: string,
) =>
  call("POST", `/api/v1/bills/${billId}/draft/items`, cookie, {
    serveId,
    quantity,
    ...(note !== undefined && { note }),
  });
const change = (billId: string, lineId: string, quantity: number, cookie = waiter.cookie) =>
  call("PATCH", `/api/v1/bills/${billId}/draft/items/${lineId}`, cookie, { quantity });
const remove = (billId: string, lineId: string, cookie = waiter.cookie) =>
  call("DELETE", `/api/v1/bills/${billId}/draft/items/${lineId}`, cookie);
const send = (roundId: string, cookie = waiter.cookie, key?: string) =>
  call("POST", `/api/v1/rounds/${roundId}/send`, cookie, undefined, key);
const draftOf = (bill: BillView) => bill.rounds.find((round) => round.status === "draft");

describe("Rounds: the draft", () => {
  it("Change quantities in a draft: two Mojitos, then one removed, shows one Mojito", async () => {
    const bill = await openBill((await table("R1")).id, waiter.cookie);
    const added = await dataOf<BillView>(await add(bill.id, mojito.serveId, 2));
    const draft = draftOf(added)!;
    expect(draft).toMatchObject({
      seq: 1,
      status: "draft",
      subtotal: 50_000,
      items: [
        {
          itemName: "Mojito",
          serveName: "Regular",
          station: "bar",
          unitPrice: 25_000,
          quantity: 2,
          ticketId: null,
        },
      ],
    });
    // Not sent, so not on the bill's totals.
    expect(added).toMatchObject({ total: 0, pendingTotal: 0 });

    const changed = await dataOf<BillView>(await change(bill.id, draft.items[0]!.id, 1));
    expect(draftOf(changed)!.items).toMatchObject([{ itemName: "Mojito", quantity: 1 }]);
  });

  it("adds the same serve to its line, and another serve as a new line", async () => {
    const bill = await openBill((await table("R2")).id, waiter.cookie);
    await add(bill.id, mojito.serveId);
    await add(bill.id, mojito.serveId, 2);
    await add(bill.id, mojito.serveId, 1, waiter.cookie, "No ice");
    const after = await dataOf<BillView>(await add(bill.id, tibs.serveId));
    expect(draftOf(after)!.items.map((line) => [line.itemName, line.quantity, line.note])).toEqual([
      ["Mojito", 3, null],
      ["Mojito", 1, "No ice"],
      ["Tibs", 1, null],
    ]);
    expect(after.rounds).toHaveLength(1);
  });

  it("Empty draft: removing the last item removes the draft round", async () => {
    const bill = await openBill((await table("R3")).id, waiter.cookie);
    const draft = draftOf(await dataOf<BillView>(await add(bill.id, tibs.serveId)))!;
    const response = await remove(bill.id, draft.items[0]!.id);
    expect(response.status).toBe(200);
    expect((await dataOf<BillView>(response)).rounds).toEqual([]);
    expect(await db.round.count({ where: { id: draft.id } })).toBe(0);
  });

  it("is the bill owner's only", async () => {
    const bill = await openBill((await table("R4")).id, waiter.cookie);
    const response = await add(bill.id, tibs.serveId, 1, other.cookie);
    expect(response.status).toBe(403);
    expect((await errorOf(response)).message).toBe("Only the bill's owner can do this");
    // A cashier has no service.round.send.
    expect((await add(bill.id, tibs.serveId, 1, cashier.cookie)).status).toBe(403);
    expect(await db.round.count({ where: { billId: bill.id } })).toBe(0);
  });

  it("refuses a sold-out item with its name, and a serve not on the menu", async () => {
    const bill = await openBill((await table("R5")).id, waiter.cookie);
    const dulet = await menuItem(admin.cookie, "Dulet", "kitchen", 30_000);
    expect(
      (await put(`/api/v1/menu/items/${dulet.id}/sold-out`, { soldOut: true }, admin.cookie))
        .status,
    ).toBe(200);
    const soldOut = await add(bill.id, dulet.serveId);
    expect(soldOut.status).toBe(409);
    expect((await errorOf(soldOut)).message).toBe("Dulet is sold out");

    const unknown = await add(bill.id, bill.id);
    expect(unknown.status).toBe(422);
  });
});

describe("Send a round to the cashier", () => {
  it("Send a round: it shows Awaiting cashier and its items can no longer be changed", async () => {
    const bill = await openBill((await table("S1")).id, waiter.cookie);
    const draft = draftOf(await dataOf<BillView>(await add(bill.id, mojito.serveId, 2)))!;

    const { heard, stop } = listen(["cashier", "floor"]);
    const response = await send(draft.id);
    stop();
    expect(response.status).toBe(200);
    const sent = await dataOf<BillView>(response);
    expect(sent.rounds).toMatchObject([{ id: draft.id, status: "pending" }]);
    expect(sent.rounds[0]!.sentAt).not.toBeNull();
    expect(sent.pendingTotal).toBe(50_000);
    expect(heard).toEqual([
      ["cashier", { type: "round.changed", id: draft.id }],
      ["floor", { type: "round.changed", id: draft.id }],
    ]);

    // 3.3: a pending round never changes, whatever the API is asked.
    const line = draft.items[0]!.id;
    const changed = await change(bill.id, line, 5);
    expect(changed.status).toBe(409);
    expect((await errorOf(changed)).message).toBe(
      "This round was sent to the cashier and can no longer be changed",
    );
    expect((await remove(bill.id, line)).status).toBe(409);
    expect((await send(draft.id)).status).toBe(409);
    const stored = await db.roundItem.findUniqueOrThrow({ where: { id: line } });
    expect(stored.quantity).toBe(2);

    // A new item starts the next round.
    const next = await dataOf<BillView>(await add(bill.id, tibs.serveId));
    expect(next.rounds.map((round) => [round.seq, round.status])).toEqual([
      [1, "pending"],
      [2, "draft"],
    ]);
  });

  it("refuses a sold-out line with its name", async () => {
    const bill = await openBill((await table("S2")).id, waiter.cookie);
    await add(bill.id, mojito.serveId);
    const draft = draftOf(await dataOf<BillView>(await add(bill.id, kitfo.serveId)))!;
    await put(`/api/v1/menu/items/${kitfo.id}/sold-out`, { soldOut: true }, admin.cookie);

    const response = await send(draft.id);
    expect(response.status).toBe(409);
    const error = await errorOf(response);
    expect(error.message).toBe("Not available any more: Kitfo. Remove them and send again");
    expect(error.details).toMatchObject({
      reason: "unavailable",
      lines: [{ itemName: "Kitfo", serveName: "Regular" }],
    });
    expect((await db.round.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe("draft");
    await put(`/api/v1/menu/items/${kitfo.id}/sold-out`, { soldOut: false }, admin.cookie);
  });

  it("a changed price stops the send once, shows the old and new price, and the next send goes", async () => {
    const shiro = await menuItem(admin.cookie, "Shiro", "kitchen", 30_000);
    const bill = await openBill((await table("S3")).id, waiter.cookie);
    const draft = draftOf(await dataOf<BillView>(await add(bill.id, shiro.serveId, 2)))!;
    const serve = shiro.serves[0]!;
    const repriced = await patch(
      `/api/v1/menu/items/${shiro.id}/serves/${serve.id}`,
      { name: serve.name, price: 35_000, version: serve.version },
      admin.cookie,
    );
    expect(repriced.status).toBe(200);

    const { heard, stop } = listen(["cashier", "floor"]);
    const stopped = await send(draft.id);
    stop();
    expect(stopped.status).toBe(409);
    expect(await errorOf(stopped)).toMatchObject({
      details: {
        reason: "prices_changed",
        prices: [
          {
            roundItemId: draft.items[0]!.id,
            itemName: "Shiro",
            serveName: "Regular",
            oldPrice: 30_000,
            newPrice: 35_000,
          },
        ],
      },
    });
    expect(heard).toEqual([]);
    const read = await dataOf<BillView>(
      await call("GET", `/api/v1/bills/${bill.id}`, waiter.cookie),
    );
    expect(draftOf(read)).toMatchObject({ status: "draft", subtotal: 70_000 });

    const again = await send(draft.id);
    expect(again.status).toBe(200);
    expect((await dataOf<BillView>(again)).rounds[0]).toMatchObject({
      status: "pending",
      items: [{ unitPrice: 35_000 }],
    });
  });

  it("a repeated send with the same Idempotency-Key gets the first answer and sends once", async () => {
    const bill = await openBill((await table("S4")).id, waiter.cookie);
    const draft = draftOf(await dataOf<BillView>(await add(bill.id, mojito.serveId)))!;
    const { heard, stop } = listen(["cashier"]);
    const first = await send(draft.id, waiter.cookie, `send-${draft.id}`);
    const again = await send(draft.id, waiter.cookie, `send-${draft.id}`);
    stop();
    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await again.json()).toEqual(await first.json());
    expect(heard).toHaveLength(1);
  });

  it("A bartender sends a round on a tab they own", async () => {
    const tab = await openTab("Yonas", bartender.cookie);
    const draft = draftOf(
      await dataOf<BillView>(await add(tab.id, mojito.serveId, 1, bartender.cookie)),
    )!;
    expect((await send(draft.id, bartender.cookie)).status).toBe(200);
    expect((await send(draft.id, other.cookie)).status).toBe(403);
  });
});

describe("Edit a rejected round", () => {
  /** The cashier's rejection, written straight to the database: approval is FEATURE-0304's. */
  const reject = (roundId: string) =>
    db.round.update({
      where: { id: roundId },
      data: {
        status: "rejected",
        rejectReason: "item_unavailable",
        decidedAt: new Date(),
        decidedById: cashier.id,
      },
    });

  it("Item unavailable: the waiter sees the reason and can edit the round, which returns to draft", async () => {
    const bill = await openBill((await table("E1")).id, waiter.cookie);
    const draft = draftOf(await dataOf<BillView>(await add(bill.id, tibs.serveId)))!;
    await send(draft.id);
    await reject(draft.id);

    const read = await dataOf<BillView>(
      await call("GET", `/api/v1/bills/${bill.id}`, waiter.cookie),
    );
    expect(read.rounds[0]).toMatchObject({ status: "rejected", rejectReason: "item_unavailable" });

    const { heard, stop } = listen(["floor"]);
    const response = await call("POST", `/api/v1/rounds/${draft.id}/edit`, waiter.cookie);
    stop();
    expect(response.status).toBe(200);
    const edited = await dataOf<BillView>(response);
    expect(edited.rounds[0]).toMatchObject({ id: draft.id, status: "draft" });
    expect(heard).toEqual([["floor", { type: "round.changed", id: draft.id }]]);

    // Editable again, then sent: the old decision is cleared.
    const line = edited.rounds[0]!.items[0]!.id;
    expect((await change(bill.id, line, 2)).status).toBe(200);
    const resent = await dataOf<BillView>(await send(draft.id));
    expect(resent.rounds[0]).toMatchObject({
      status: "pending",
      rejectReason: null,
      decidedBy: null,
      items: [{ quantity: 2 }],
    });
  });

  it("is refused while another draft exists: 'Send or clear the current round first'", async () => {
    const bill = await openBill((await table("E2")).id, waiter.cookie);
    const first = draftOf(await dataOf<BillView>(await add(bill.id, tibs.serveId)))!;
    await send(first.id);
    await reject(first.id);
    await add(bill.id, mojito.serveId);

    const response = await call("POST", `/api/v1/rounds/${first.id}/edit`, waiter.cookie);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).message).toBe("Send or clear the current round first");
    expect((await db.round.findUniqueOrThrow({ where: { id: first.id } })).status).toBe("rejected");

    expect((await call("POST", `/api/v1/rounds/${first.id}/edit`, other.cookie)).status).toBe(403);
  });

  it("refuses a round that is not rejected", async () => {
    const bill = await openBill((await table("E3")).id, waiter.cookie);
    const draft = draftOf(await dataOf<BillView>(await add(bill.id, tibs.serveId)))!;
    await send(draft.id);
    const response = await call("POST", `/api/v1/rounds/${draft.id}/edit`, waiter.cookie);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe("record_changed");
  });
});
