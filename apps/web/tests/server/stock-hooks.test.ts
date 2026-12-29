import type { BillView } from "@waldo/contracts";
import {
  addDraftItem,
  counterServe,
  markReady,
  sendRound as sendDraft,
  type PreparedTicket,
  type ServiceHooks,
} from "@waldo/core/service";
import { afterAll, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { guard } from "@/server/auth";
import { contextFor } from "@/server/context";
import { db } from "@/server/db";
import { isFlagEnabled, venueFlag } from "@/server/feature-flags";
import { putFlag, signedInStaff } from "./helpers";
import {
  approve,
  call,
  dataOf,
  menuItem,
  openBill,
  openDay,
  openTab,
  sendRound,
} from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * The service hooks of EPIC-09/D2 (FEATURE-0901 task 1.6), with fake hooks
 * passed straight to the use cases: where `ticketPrepared` runs, that a
 * throwing hook rolls the ticket back, and how `servingsLeft` refuses a
 * draft line and a send. The app's own hooks are tested by the lanes; the
 * existing service tests run through the API with the hooks `createCore()`
 * binds, which do nothing while the lanes' slots are `undefined`. Last,
 * `venueFlag` (D10).
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "stock-hooks-boss@example.et");
const cashier = await signedInStaff("cashier", "stock-hooks-cashier@example.et");
const waiter = await signedInStaff("waiter", "stock-hooks-waiter@example.et");
const bartender = await signedInStaff("bartender", "stock-hooks-bar@example.et");
const day = await openDay(cashier.cookie);

const beer = await menuItem(admin.cookie, "Hooks lager", "bar", 12_000);
const whisky = await menuItem(admin.cookie, "Hooks whisky", "bar", 30_000);
const section = await addSection("Hooks terrace", admin.cookie);
const ctxOf = async (headers: Headers) => contextFor(await guard.requirePrincipal(headers));

/** Fake hooks recording each prepared ticket. */
function recording(fail = false) {
  const prepared: PreparedTicket[] = [];
  const hooks: ServiceHooks = {
    ticketPrepared: vi.fn(async (_ctx, _tx, ticket: PreparedTicket) => {
      prepared.push(ticket);
      if (fail) throw new Error("stock is down");
    }),
  };
  return { hooks, prepared };
}

/** A bar ticket, approved and queued, on a waiter's table or the bartender's own tab. */
async function queuedBarTicket(on: "table" | "tab", lines: [string, number][]) {
  const bill =
    on === "table"
      ? await openBill(
          (await addTable(section.id, `H${Math.random().toString(36).slice(2, 6)}`, admin.cookie))
            .id,
          waiter.cookie,
        )
      : await openTab(`Hooks tab ${Math.random().toString(36).slice(2, 6)}`, bartender.cookie);
  const owner = on === "table" ? waiter : bartender;
  const roundId = await sendRound(bill.id, lines, owner.cookie);
  await approve(roundId, cashier.cookie);
  return db.ticket.findFirstOrThrow({ where: { roundId, station: "bar" } });
}
const statusOf = async (id: string) =>
  (await db.ticket.findUniqueOrThrow({ where: { id } })).status;

describe("ticketPrepared (D2)", () => {
  it("runs once when a ticket is marked ready, with its day and lines", async () => {
    const ticket = await queuedBarTicket("table", [
      [beer.serveId, 2],
      [whisky.serveId, 1],
    ]);
    const { hooks, prepared } = recording();
    const result = await markReady(await ctxOf(bartender.headers), hooks, ticket.id);
    expect(result.ok).toBe(true);
    expect(hooks.ticketPrepared).toHaveBeenCalledTimes(1);
    expect(prepared).toEqual([
      {
        id: ticket.id,
        station: "bar",
        businessDayId: day.id,
        lines: expect.arrayContaining([
          { serveId: beer.serveId, quantity: 2 },
          { serveId: whisky.serveId, quantity: 1 },
        ]),
      },
    ]);
    expect(prepared[0]!.lines).toHaveLength(2);

    // Marked ready again: already handled, and the hook does not run twice.
    const again = await markReady(await ctxOf(bartender.headers), hooks, ticket.id);
    expect(again.ok).toBe(false);
    expect(hooks.ticketPrepared).toHaveBeenCalledTimes(1);

    // Served by the waiter: the hook never runs.
    const served = await call("POST", `/api/v1/tickets/${ticket.id}/served`, waiter.cookie);
    expect(served.status).toBe(200);
    expect(await statusOf(ticket.id)).toBe("served");
    expect(hooks.ticketPrepared).toHaveBeenCalledTimes(1);
  });

  it("runs on a counter serve from queued, and not from ready", async () => {
    const queued = await queuedBarTicket("tab", [[beer.serveId, 3]]);
    const fromQueued = recording();
    const served = await counterServe(await ctxOf(bartender.headers), fromQueued.hooks, queued.id);
    expect(served.ok).toBe(true);
    expect(fromQueued.prepared).toEqual([
      {
        id: queued.id,
        station: "bar",
        businessDayId: day.id,
        lines: [{ serveId: beer.serveId, quantity: 3 }],
      },
    ]);

    const ready = await queuedBarTicket("tab", [[beer.serveId, 1]]);
    const atReady = recording();
    expect((await markReady(await ctxOf(bartender.headers), atReady.hooks, ready.id)).ok).toBe(
      true,
    );
    const fromReady = recording();
    const handed = await counterServe(await ctxOf(bartender.headers), fromReady.hooks, ready.id);
    expect(handed.ok).toBe(true);
    expect(await statusOf(ready.id)).toBe("served");
    expect(fromReady.hooks.ticketPrepared).not.toHaveBeenCalled();
  });

  it("rolls the ticket back when the hook throws", async () => {
    const ticket = await queuedBarTicket("table", [[beer.serveId, 1]]);
    const { hooks } = recording(true);
    await expect(markReady(await ctxOf(bartender.headers), hooks, ticket.id)).rejects.toThrow(
      "stock is down",
    );
    const row = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(row).toMatchObject({ status: "queued", readyAt: null });
    expect(await db.notification.count({ where: { entityId: ticket.id } })).toBe(0);

    const tab = await queuedBarTicket("tab", [[beer.serveId, 1]]);
    await expect(
      counterServe(await ctxOf(bartender.headers), recording(true).hooks, tab.id),
    ).rejects.toThrow("stock is down");
    expect(await statusOf(tab.id)).toBe("queued");
  });
});

describe("servingsLeft (D2, D4)", () => {
  /** Whisky has none left; the lager is not tracked (not in the answer). */
  const hooks: ServiceHooks = {
    servingsLeft: vi.fn(async (_tx, serveIds: readonly string[]) => {
      const left = new Map<string, number>();
      if (serveIds.includes(whisky.serveId)) left.set(whisky.serveId, 0);
      return left;
    }),
  };

  it("refuses to add a serve with none left as none_left, and adds an untracked one", async () => {
    const table = await addTable(section.id, "H-left", admin.cookie);
    const bill = await openBill(table.id, waiter.cookie);
    const ctx = await ctxOf(waiter.headers);

    const refused = await addDraftItem(ctx, hooks, bill.id, {
      serveId: whisky.serveId,
      quantity: 1,
    });
    expect(refused).toEqual({
      ok: false,
      error: {
        code: "conflict",
        message: "Hooks whisky, Regular: none left in stock",
        details: { reason: "none_left" },
      },
    });

    const added = await addDraftItem(ctx, hooks, bill.id, { serveId: beer.serveId, quantity: 2 });
    expect(added.ok).toBe(true);
  });

  it("refuses to send a draft with a line that has none left as unavailable", async () => {
    const table = await addTable(section.id, "H-send", admin.cookie);
    const bill = await openBill(table.id, waiter.cookie);
    // Added while there was some left: through the API, whose hooks do nothing yet.
    for (const serveId of [beer.serveId, whisky.serveId]) {
      const response = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
        serveId,
        quantity: 1,
      });
      expect(response.status).toBe(200);
    }
    const draft = (
      await dataOf<BillView>(await call("GET", `/api/v1/bills/${bill.id}`, waiter.cookie))
    ).rounds.find((round) => round.status === "draft")!;

    const result = await sendDraft(await ctxOf(waiter.headers), hooks, draft.id);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({
      code: "conflict",
      message: "Not available any more: Hooks whisky. Remove them and send again",
      details: { reason: "unavailable" },
    });
    expect((await db.round.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe("draft");
  });
});

describe("venueFlag (D10)", () => {
  it("ignores a role target: stock on for bartenders is still off for the venue", async () => {
    const target = { targetType: "role", subjectId: "bartender", value: true } as const;
    expect((await putFlag("stock", { targets: [target] }, admin.cookie)).status).toBe(200);
    expect(await isFlagEnabled("stock", { userId: bartender.id, roles: ["bartender"] })).toBe(true);
    expect(await venueFlag("stock")).toBe(false);

    expect(
      (await putFlag("stock", { defaultValue: true, targets: [], version: 0 }, admin.cookie))
        .status,
    ).toBe(200);
    expect(await venueFlag("stock")).toBe(true);
    expect((await putFlag("stock", { defaultValue: false, version: 1 }, admin.cookie)).status).toBe(
      200,
    );
    expect(await venueFlag("stock")).toBe(false);
  });
});
