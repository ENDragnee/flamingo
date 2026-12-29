import { STOCK_MESSAGES, type StockMovementPage } from "@waldo/contracts";
import { applyMovements, type LedgerCtx, type NewMovement } from "@waldo/core/stock";
import { withTx } from "@waldo/db";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { auditEntries, putFlag, signedInStaff } from "./helpers";
import {
  approve,
  call,
  dataOf,
  errorOf,
  menuItem,
  openDay,
  openTab,
  sendRound,
} from "./service-helpers";

/**
 * An item's history (FEATURE-0906; EPIC-09/D14, D16; stock-control spec
 * "Ledger always matches on hand", "History pages") through the mounted
 * route: newest first, 50 a page on a keyset of `(at, id)`, each row with
 * the amount on hand after it, its ticket's label, the person and the
 * business date; `kinds` filters the rows and never the balances; a cursor
 * the history did not give is refused; and the read is the item's
 * station's.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "stock-history-boss@example.et");
const cashier = await signedInStaff("cashier", "stock-history-cashier@example.et");
const waiter = await signedInStaff("waiter", "stock-history-waiter@example.et");
const bartender = await signedInStaff("bartender", "stock-history-bar@example.et");
const kitchen = await signedInStaff("kitchen", "stock-history-kitchen@example.et");
if ((await putFlag("stock", { defaultValue: true }, admin.cookie)).status !== 200) {
  throw new Error("could not switch stock on");
}

const ledger: LedgerCtx = {
  clock,
  audit,
  events: { add: () => {} },
  cache: { invalidate: async () => {} },
  stockTracking: async () => false,
};

let made = 0;
async function stockItem(station: "bar" | "kitchen" = "bar") {
  made += 1;
  return db.stockItem.create({
    data: { name: `History item ${made}`, station, unit: "ml", onHand: 0, lowAt: 0 },
  });
}

/** One movement by admin, outside any day unless given. */
const move = (
  stockItemId: string,
  kind: NewMovement["kind"],
  quantity: number,
  extra: Partial<Pick<NewMovement, "reason" | "ticketId" | "businessDayId" | "actorId">> = {},
): NewMovement => ({
  stockItemId,
  kind,
  quantity,
  reason: null,
  actorId: admin.id,
  businessDayId: null,
  ...extra,
});
/** Every movement of one call is written at the same `at`. */
const apply = (movements: NewMovement[]) =>
  withTx(db, (tx) => applyMovements(ledger, tx, movements));

const historyOf = (id: string, cookie: string, query = "") =>
  call("GET", `/api/v1/stock/items/${id}/movements${query ? `?${query}` : ""}`, cookie);
async function page(id: string, query = "") {
  const response = await historyOf(id, admin.cookie, query);
  expect(response.status).toBe(200);
  return dataOf<StockMovementPage>(response);
}
/** Every page in turn, from the first. */
async function allPages(id: string, kinds?: string) {
  const pages: StockMovementPage[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams();
    if (kinds) query.set("kinds", kinds);
    if (cursor) query.set("cursor", cursor);
    const next = await page(id, query.toString());
    pages.push(next);
    cursor = next.nextCursor;
  } while (cursor && pages.length < 10);
  return pages;
}

const onHandOf = async (id: string) =>
  (await db.stockItem.findUniqueOrThrow({ where: { id } })).onHand;
/** The ledger as the database holds it, newest first, with each row's balance after it. */
async function ledgerOf(id: string) {
  const rows = await db.stockMovement.findMany({
    where: { stockItemId: id },
    orderBy: [{ at: "desc" }, { id: "desc" }],
  });
  let balance = await onHandOf(id);
  return rows.map((row) => {
    const entry = { id: row.id.toString(), quantity: row.quantity, balanceAfter: balance };
    balance -= row.quantity;
    return entry;
  });
}
const nameOf = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id } })).name;
/** The reasons of someone's refusals, from the audit log, oldest first. */
async function deniedReasons(actorId: string) {
  await audit.flush();
  const entries = await auditEntries("auth.denied", actorId);
  return entries.map((entry) => (entry.metadata as { reason: string }).reason);
}

/** A bar ticket of the open day, sent and approved through the API. */
const day = await openDay(cashier.cookie);
const beer = await menuItem(admin.cookie, "History beer", "bar", 12_000);
const tab = await openTab("History tab", waiter.cookie);
const roundId = await sendRound(tab.id, [[beer.serveId, 2]], waiter.cookie);
await approve(roundId, cashier.cookie);
const ticket = await db.ticket.findFirstOrThrow({ where: { roundId, station: "bar" } });

describe("The history (6.1)", () => {
  it("Ledger always matches on hand: the rows add up to onHand and each shows the balance after it", async () => {
    const draft = await stockItem();
    await apply([move(draft.id, "receive", 30_000, { reason: "Two kegs" })]);
    await apply([
      move(draft.id, "consume", -1_120, {
        ticketId: ticket.id,
        businessDayId: day.id,
        actorId: bartender.id,
      }),
    ]);
    await apply([move(draft.id, "waste", -40, { reason: "Dropped glass", businessDayId: day.id })]);
    await apply([move(draft.id, "count_adjust", -150, { reason: "Counted after close" })]);
    await apply([move(draft.id, "reverse", 560, { ticketId: ticket.id, businessDayId: day.id })]);

    const { movements, nextCursor } = await page(draft.id);
    const onHand = await onHandOf(draft.id);
    expect(onHand).toBe(30_000 - 1_120 - 40 - 150 + 560);
    expect(nextCursor).toBeNull();
    expect(movements.map((row) => row.kind)).toEqual([
      "reverse",
      "count_adjust",
      "waste",
      "consume",
      "receive",
    ]);
    expect(movements[0]!.balanceAfter).toBe(onHand);
    expect(movements.reduce((sum, row) => sum + row.quantity, 0)).toBe(onHand);
    for (const [index, row] of movements.entries()) {
      const older = movements[index + 1];
      expect(row.balanceAfter - row.quantity).toBe(older?.balanceAfter ?? 0);
    }
    expect(movements.map((row) => row.balanceAfter)).toEqual([
      29_250, 28_690, 28_840, 28_880, 30_000,
    ]);
  });

  it("labels a consume row with its ticket, its person and its business day", async () => {
    const gin = await stockItem();
    await apply([move(gin.id, "receive", 3_000)]);
    await apply([
      move(gin.id, "consume", -80, {
        ticketId: ticket.id,
        businessDayId: day.id,
        actorId: bartender.id,
      }),
    ]);

    const [consume, receive] = (await page(gin.id)).movements;
    expect(consume).toMatchObject({
      kind: "consume",
      quantity: -80,
      balanceAfter: 2_920,
      reason: null,
      ticket: { id: ticket.id, label: `B-${ticket.number}` },
      actor: { id: bartender.id, name: await nameOf(bartender.id) },
      businessDate: day.businessDate,
    });
    expect(consume!.id).toMatch(/^\d+$/);
    expect(new Date(consume!.at).toISOString()).toBe(consume!.at);
    // A delivery before the day opens is in the history with no business date.
    expect(receive).toMatchObject({
      kind: "receive",
      balanceAfter: 3_000,
      ticket: null,
      actor: { id: admin.id, name: await nameOf(admin.id) },
      businessDate: null,
    });
  });

  it("filters by kinds without changing any balance", async () => {
    const vodka = await stockItem();
    await apply([move(vodka.id, "receive", 2_000)]);
    await apply([move(vodka.id, "waste", -40, { reason: "Spilt" })]);
    await apply([move(vodka.id, "receive", 750)]);
    await apply([move(vodka.id, "count_adjust", -10, { reason: "Counted" })]);
    await apply([move(vodka.id, "waste", -25, { reason: "Bad pour" })]);

    const full = await ledgerOf(vodka.id);
    const { movements } = await page(vodka.id, "kinds=waste,count_adjust");
    expect(movements.map((row) => row.kind)).toEqual(["waste", "count_adjust", "waste"]);
    for (const row of movements) {
      expect(row.balanceAfter).toBe(full.find((entry) => entry.id === row.id)!.balanceAfter);
    }
    expect((await page(vodka.id, "kinds=reverse")).movements).toEqual([]);
  });

  it("refuses an unknown kind on kinds", async () => {
    const item = await stockItem();
    const response = await historyOf(item.id, admin.cookie, "kinds=waste,spill");
    expect(response.status).toBe(422);
    expect(await errorOf(response)).toMatchObject({
      code: "validation",
      details: { fields: [{ field: "kinds", messages: [STOCK_MESSAGES.kinds] }] },
    });
  });
});

describe("Paging (6.2)", () => {
  it("History pages: 120 movements are three pages, every one exactly once, with the right balances", async () => {
    const keg = await stockItem();
    // 15 calls of 8 rows: each call's rows share one `at`, so both
    // page boundaries (rows 50 and 100) fall inside a group of equal `at`s.
    let left = 120;
    let batch = 0;
    while (left > 0) {
      batch += 1;
      const size = Math.min(8, left);
      await apply(
        Array.from({ length: size }, (_, index) =>
          index === 0 && batch === 1
            ? move(keg.id, "receive", 100_000)
            : move(keg.id, "waste", -(index + 1), { reason: `Spill ${batch}.${index}` }),
        ),
      );
      left -= size;
    }

    const pages = await allPages(keg.id);
    expect(pages.map((one) => one.movements.length)).toEqual([50, 50, 20]);
    expect(pages.at(-1)!.nextCursor).toBeNull();
    const rows = pages.flatMap((one) => one.movements);
    expect(new Set(rows.map((row) => row.id)).size).toBe(120);
    const full = await ledgerOf(keg.id);
    expect(rows.map(({ id, quantity, balanceAfter }) => ({ id, quantity, balanceAfter }))).toEqual(
      full,
    );
    expect(rows[0]!.balanceAfter).toBe(await onHandOf(keg.id));
    expect(rows.at(-1)!.balanceAfter).toBe(100_000);
    // Several rows share one `at` across a page boundary.
    expect(pages[0]!.movements.at(-1)!.at).toBe(pages[1]!.movements[0]!.at);
    expect(pages[1]!.movements.at(-1)!.at).toBe(pages[2]!.movements[0]!.at);
  });

  it("keeps an older page's balances when a movement lands between two reads", async () => {
    const rum = await stockItem();
    for (let index = 0; index < 60; index += 1) {
      await apply([
        move(rum.id, index === 0 ? "receive" : "waste", index === 0 ? 5_000 : -1, {
          reason: index === 0 ? null : "Spilt",
        }),
      ]);
    }
    const before = await ledgerOf(rum.id);
    const first = await page(rum.id);
    await apply([move(rum.id, "receive", 750)]);
    const second = await page(rum.id, `cursor=${first.nextCursor}`);

    expect(second.movements.map((row) => row.balanceAfter)).toEqual(
      before.slice(50).map((entry) => entry.balanceAfter),
    );
    expect(second.nextCursor).toBeNull();
  });

  it("pages a filtered history on its own cursor", async () => {
    const tonic = await stockItem();
    await apply([move(tonic.id, "receive", 10_000)]);
    for (let index = 0; index < 55; index += 1) {
      await apply([
        move(tonic.id, "waste", -2, { reason: "Flat" }),
        move(tonic.id, "receive", 1, { reason: "Topped up" }),
      ]);
    }
    const pages = await allPages(tonic.id, "waste");
    expect(pages.map((one) => one.movements.length)).toEqual([50, 5]);
    const full = await ledgerOf(tonic.id);
    for (const row of pages.flatMap((one) => one.movements)) {
      expect(row.kind).toBe("waste");
      expect(row.balanceAfter).toBe(full.find((entry) => entry.id === row.id)!.balanceAfter);
    }
  });

  it("refuses a cursor this history did not give with 422 on cursor", async () => {
    const mine = await stockItem();
    const other = await stockItem();
    for (const item of [mine, other]) {
      for (let index = 0; index < 51; index += 1) {
        await apply([move(item.id, "receive", 1)]);
      }
    }
    const foreign = (await page(other.id)).nextCursor;
    expect(foreign).not.toBeNull();
    for (const cursor of [foreign!, "nonsense", Buffer.from("{}").toString("base64url")]) {
      const response = await historyOf(mine.id, admin.cookie, `cursor=${cursor}`);
      expect(response.status).toBe(422);
      expect(await errorOf(response)).toMatchObject({
        code: "validation",
        message: STOCK_MESSAGES.badCursor,
        details: { fields: [{ field: "cursor", messages: [STOCK_MESSAGES.badCursor] }] },
      });
    }
  });
});

describe("The route (6.3)", () => {
  it("is the item's station's: a bartender reads bar stock, and gets 403 out-of-scope for kitchen stock", async () => {
    const bar = await stockItem("bar");
    const injera = await stockItem("kitchen");
    await apply([move(bar.id, "receive", 750), move(injera.id, "receive", 40)]);

    expect((await historyOf(bar.id, bartender.cookie)).status).toBe(200);
    expect((await historyOf(injera.id, kitchen.cookie)).status).toBe(200);
    expect((await historyOf(injera.id, bartender.cookie)).status).toBe(403);
    expect((await historyOf(bar.id, kitchen.cookie)).status).toBe(403);
    expect(await deniedReasons(bartender.id)).toEqual(["out-of-scope"]);
    expect(await deniedReasons(kitchen.id)).toEqual(["out-of-scope"]);
  });

  it("refuses a waiter before saying whether the item exists", async () => {
    const item = await stockItem();
    for (const id of [item.id, "00000000-0000-4000-8000-000000000001"]) {
      expect((await historyOf(id, waiter.cookie)).status).toBe(403);
    }
    expect(await deniedReasons(waiter.id)).toEqual(["not-granted", "not-granted"]);
  });

  it("answers not_found for an unknown id", async () => {
    for (const id of ["00000000-0000-4000-8000-000000000001", "not-an-id"]) {
      const response = await historyOf(id, admin.cookie);
      expect(response.status).toBe(404);
      expect(await errorOf(response)).toMatchObject({
        code: "not_found",
        message: STOCK_MESSAGES.notFound,
      });
    }
  });
});
