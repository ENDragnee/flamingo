import { topicsFor } from "@waldo/capabilities";
import type { BillPaymentView, RealtimeEvent } from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { payCash } from "./billing-helpers";
import { signedInStaff } from "./helpers";
import { approve, call, dataOf, menuItem, openDay, openTab, sendRound } from "./service-helpers";

/**
 * What the owner of a tab hears on their own topic (EPIC-03/D9's amendment
 * of 2026-12-30). A bartender does not hear `floor`, so a change someone else
 * makes to their tab, or they make on another device, reaches the open bill
 * only this way. Through the mounted `/api` route, against a real database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "owner-boss@example.et");
const cashier = await signedInStaff("cashier", "owner-cashier@example.et");
const kitchen = await signedInStaff("kitchen", "owner-kitchen@example.et");
const bartender = await signedInStaff("bartender", "owner-bar@example.et");
await openDay(cashier.cookie);
const tibs = await menuItem(admin.cookie, "Tibs", "kitchen", 45_000);

/**
 * What the bartender hears of these types while `write` runs, each with what
 * another connection reads at that moment: a signal sent before the commit
 * would find the old value.
 */
async function heardDuring<T>(
  types: RealtimeEvent["type"][],
  read: () => Promise<T>,
  write: () => Promise<unknown>,
) {
  const heard: { event: RealtimeEvent; found: Promise<T> }[] = [];
  const stop = realtime.memory!.subscribe([userTopic(bartender.id)], (_topic, event) => {
    if (types.includes(event.type)) heard.push({ event, found: read() });
  });
  await write();
  stop();
  return Promise.all(heard.map(async ({ event, found }) => ({ event, found: await found })));
}

const SCREEN: RealtimeEvent["type"][] = ["bill.changed", "round.changed", "ticket.changed"];
const billStatus = (id: string) => async () =>
  (await db.bill.findUniqueOrThrow({ where: { id } })).status;
const ok = async (response: Promise<Response>) => expect((await response).status).toBe(200);

/** The bartender's tab with one round of food, approved. */
async function foodTab(name: string) {
  const tab = await openTab(name, bartender.cookie);
  const roundId = await sendRound(tab.id, [[tibs.serveId, 1]], bartender.cookie);
  await approve(roundId, cashier.cookie);
  const ticket = await db.ticket.findFirstOrThrow({ where: { roundId } });
  return { tab, roundId, ticket };
}
const ready = (id: string) => call("POST", `/api/v1/tickets/${id}/ready`, kitchen.cookie);
const served = (id: string) => call("POST", `/api/v1/tickets/${id}/served`, bartender.cookie);
const voidBill = (id: string) =>
  call("POST", `/api/v1/bills/${id}/void`, admin.cookie, { reason: "Test" });

describe("A bartender's own tab", () => {
  it("reaches them on their own topic only: they hear neither floor nor the kitchen", async () => {
    const actor = await guard.authorize(bartender.headers, "service.bill.open-tab");
    const topics = topicsFor(actor);
    expect(topics).toContain(userTopic(bartender.id));
    expect(topics).not.toContain("floor");
    expect(topics).not.toContain("kitchen");
  });

  it("an approved round with food only: heard once, after commit; a second approval sends nothing", async () => {
    const tab = await openTab("Approved", bartender.cookie);
    const id = await sendRound(tab.id, [[tibs.serveId, 1]], bartender.cookie);
    const status = async () => (await db.round.findUniqueOrThrow({ where: { id } })).status;

    expect(await heardDuring(SCREEN, status, () => approve(id, cashier.cookie))).toEqual([
      { event: { type: "round.changed", id }, found: "approved" },
    ]);
    const again = await heardDuring(SCREEN, status, async () => {
      const refused = await call("POST", `/api/v1/rounds/${id}/approve`, cashier.cookie);
      expect(refused.status).toBe(409);
    });
    expect(again).toEqual([]);
  });

  it("a kitchen ticket served on another device: heard once, after commit; not when refused", async () => {
    const { ticket } = await foodTab("Served");
    const status = async () =>
      (await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status;
    const early = await heardDuring(SCREEN, status, async () =>
      expect((await served(ticket.id)).status).toBe(409),
    );
    expect(early).toEqual([]);

    await ok(ready(ticket.id));
    expect(await heardDuring(SCREEN, status, () => ok(served(ticket.id)))).toEqual([
      { event: { type: "ticket.changed", id: ticket.id }, found: "served" },
    ]);
  });

  it("a voided bill: heard once, after commit, with work stopped on it; not when refused", async () => {
    const { tab } = await foodTab("Voided");
    const status = billStatus(tab.id);
    expect(await heardDuring(SCREEN, status, () => ok(voidBill(tab.id)))).toEqual([
      { event: { type: "bill.changed", id: tab.id }, found: "voided" },
    ]);
    const again = await heardDuring(SCREEN, status, async () =>
      expect((await voidBill(tab.id)).status).toBe(409),
    );
    expect(again).toEqual([]);
  });

  it("a paid bill: heard once, after commit, when its last part is paid", async () => {
    const { tab, ticket } = await foodTab("Paid");
    await ok(ready(ticket.id));
    await ok(served(ticket.id));
    const split = await call("POST", `/api/v1/bills/${tab.id}/split`, cashier.cookie, {
      mode: "even",
      parts: 2,
    });
    const [first, last] = (await dataOf<BillPaymentView>(split)).parts;
    // The bill's screen shows no part, so the first changes nothing on it.
    expect(
      await heardDuring(SCREEN, billStatus(tab.id), () => payCash(first!.id, cashier.cookie)),
    ).toEqual([]);
    expect(
      await heardDuring(SCREEN, billStatus(tab.id), () => payCash(last!.id, cashier.cookie)),
    ).toEqual([{ event: { type: "bill.changed", id: tab.id }, found: "paid" }]);
  });
});
