import type { StockItemList, StockItemView } from "@waldo/contracts";
import { applyMovements, type LedgerCtx, type NewMovement } from "@waldo/core/stock";
import { withTx } from "@waldo/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { auditEntries, putFlag, signedInStaff } from "./helpers";
import { call, dataOf, errorOf, listen, menuItem } from "./service-helpers";

/**
 * Stock items (FEATURE-0902; EPIC-09/D11, D12, D14, D16, D17, D18) through
 * the mounted `/api` route: admin adds, edits, archives and restores them,
 * each audited and signalled on the item's station; the list and one item
 * are scoped to the stations the caller may see, low items first, with the
 * screen's day's "used today" and "waste today". Recipes (0903) and ticket
 * use (0904) are other lanes', so their rows are written here directly, and
 * movements go through the base's `applyMovements`.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});
afterEach(() => vi.restoreAllMocks());

const admin = await signedInStaff("admin", "stock-items-boss@example.et");
const bartender = await signedInStaff("bartender", "stock-items-bar@example.et");
const kitchen = await signedInStaff("kitchen", "stock-items-kitchen@example.et");
const waiter = await signedInStaff("waiter", "stock-items-waiter@example.et");
const cashier = await signedInStaff("cashier", "stock-items-cashier@example.et");

beforeAll(async () => {
  const flag = await putFlag("stock", { defaultValue: true }, admin.cookie);
  if (flag.status !== 200) throw new Error(`Turning stock on answered ${flag.status}`);
});

const ITEMS = "/api/v1/stock/items";
let keys = 0;
/** A write with a fresh `Idempotency-Key`, unless one is given. */
const write = (
  method: "POST" | "PATCH",
  path: string,
  body: unknown,
  cookie = admin.cookie,
  key = `stock-items-${(keys += 1)}`,
) => call(method, path, cookie, body, key);
const read = (path: string, cookie: string) => call("GET", path, cookie);

async function add(fields: Record<string, unknown>): Promise<StockItemView> {
  const response = await write("POST", ITEMS, fields);
  expect(response.status).toBe(201);
  return dataOf<StockItemView>(response);
}
async function list(cookie: string, query = ""): Promise<StockItemList> {
  const response = await read(`${ITEMS}${query}`, cookie);
  expect(response.status).toBe(200);
  return dataOf<StockItemList>(response);
}
const names = (answer: StockItemList) => answer.items.map((item) => item.name);

/** The reasons of someone's refusals, from the audit log (a staff 403 does not say why). */
async function deniedReasons(actorId: string) {
  await audit.flush();
  const entries = await auditEntries("auth.denied", actorId);
  return entries.map((entry) => (entry.metadata as { reason: string }).reason);
}
async function entriesOf(action: string, itemId: string) {
  await audit.flush();
  return db.auditEntry.findMany({
    where: { action, entityId: itemId },
    orderBy: { id: "asc" },
  });
}

// ── Movements and recipes, written as the other lanes will ───────────────

const ledger: LedgerCtx = {
  clock,
  audit,
  events: { add: () => {} },
  cache: { invalidate: async () => {} },
  stockTracking: async () => false,
};
const move = (movements: NewMovement[]) =>
  withTx(db, (tx) => applyMovements(ledger, tx, movements));
const receive = (stockItemId: string, quantity: number, businessDayId: string | null = null) =>
  move([{ stockItemId, kind: "receive", quantity, actorId: admin.id, businessDayId }]);

let tickets = 0;
/** An approved round's bar ticket of `businessDayId`, for a `consume` row. */
async function ticketOf(businessDayId: string) {
  tickets += 1;
  const bill = await db.bill.create({
    data: { kind: "tab", tabName: `Stock ${tickets}`, ownerId: bartender.id, businessDayId },
  });
  const round = await db.round.create({
    data: { billId: bill.id, seq: 1, status: "approved", createdById: bartender.id },
  });
  return db.ticket.create({
    data: { roundId: round.id, businessDayId, station: "bar", number: tickets },
  });
}
async function pour(stockItemId: string, quantity: number, businessDayId: string) {
  const ticket = await ticketOf(businessDayId);
  await move([
    {
      stockItemId,
      kind: "consume",
      quantity: -quantity,
      ticketId: ticket.id,
      actorId: bartender.id,
      businessDayId,
    },
  ]);
}
const waste = (stockItemId: string, quantity: number, businessDayId: string) =>
  move([
    {
      stockItemId,
      kind: "waste",
      quantity: -quantity,
      reason: "Glass dropped",
      actorId: bartender.id,
      businessDayId,
    },
  ]);

/** A menu item whose "Regular" serve's recipe uses `stockItemId`. */
async function inRecipe(name: string, stockItemId: string, quantity = 30) {
  const item = await menuItem(admin.cookie, name, "bar", 25000);
  await db.serveComponent.create({ data: { serveId: item.serveId, stockItemId, quantity } });
  return item;
}

async function day(businessDate: string, status: "open" | "closed", closedAt?: Date) {
  return db.businessDay.create({
    data: {
      businessDate: new Date(businessDate),
      openingFloat: 0,
      openedById: cashier.id,
      status,
      ...(status === "closed" && {
        closedAt: closedAt ?? new Date(),
        closedById: cashier.id,
        expectedCash: 0,
        countedCash: 0,
        cashDifference: 0,
      }),
    },
  });
}

// ── The tests ─────────────────────────────────────────────────────────────

describe("adding a stock item (D12)", () => {
  it("Add a spirit: on the bar list with 0 ml on hand and never counted, audited and signalled", async () => {
    const { heard, stop } = listen(["bar", "kitchen", "floor", "cashier"]);
    const johnnie = await add({
      name: "  Johnnie Walker Black ",
      station: "bar",
      category: "Spirits",
      unit: "ml",
      packSize: 750,
      packLabel: "bottle",
      lowAt: 1500,
    });
    stop();
    expect(johnnie).toMatchObject({
      name: "Johnnie Walker Black",
      station: "bar",
      category: "Spirits",
      unit: "ml",
      packSize: 750,
      packLabel: "bottle",
      onHand: 0,
      packs: { whole: 0, rest: 0 },
      lowAt: 1500,
      lossPercent: 0,
      low: true,
      countNeeded: false,
      countedAt: null,
      usedToday: 0,
      wasteToday: 0,
      recipeCount: 0,
      archivedAt: null,
      version: 0,
    });
    expect(heard).toEqual([["bar", { type: "stock.changed", id: johnnie.id }]]);

    const bar = await list(bartender.cookie);
    expect(bar.items.find((item) => item.id === johnnie.id)).toEqual(johnnie);
    expect(bar.neverCounted).toBe(bar.items.length);

    const [entry] = await entriesOf("stock.item-created", johnnie.id);
    expect(entry).toMatchObject({
      actorId: admin.id,
      entityType: "stock-item",
      before: null,
      after: {
        name: "Johnnie Walker Black",
        station: "bar",
        category: "Spirits",
        unit: "ml",
        packSize: 750,
        packLabel: "bottle",
        lowAt: 1500,
        lossBp: 0,
      },
    });
  });

  it("Draft beer with line loss: 12% is stored as 1200 basis points and shown as 12", async () => {
    const draft = await add({
      name: "Habesha draft",
      station: "bar",
      category: "Draft",
      unit: "ml",
      packSize: 50_000,
      packLabel: "keg",
      lossPercent: 12,
    });
    expect(draft.lossPercent).toBe(12);
    expect((await db.stockItem.findUniqueOrThrow({ where: { id: draft.id } })).lossBp).toBe(1200);
  });

  it("refuses bad fields with D12's messages", async () => {
    const response = await write("POST", ITEMS, {
      name: " ",
      station: "cellar",
      unit: "ml",
      packSize: 750,
      lowAt: -1,
      lossPercent: 51,
    });
    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe("validation");
    const fields = (error.details as { fields: { field: string; messages: string[] }[] }).fields;
    expect(Object.fromEntries(fields.map((f) => [f.field, f.messages]))).toMatchObject({
      name: ["Enter a name"],
      station: ["Choose the bar or the kitchen"],
    });
  });

  it("Duplicate name: refused with name_taken, whatever the case", async () => {
    await add({ name: "Injera", station: "kitchen", unit: "piece" });
    const response = await write("POST", ITEMS, {
      name: "injera",
      station: "kitchen",
      unit: "piece",
    });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "conflict",
      message: "There is already a stock item named Injera",
      details: { reason: "name_taken", archived: false },
    });
    expect(await db.stockItem.count({ where: { name: "Injera" } })).toBe(1);
  });

  it("Duplicate of an archived item: told to restore it instead", async () => {
    const hennessy = await add({ name: "Hennessy VS", station: "bar", unit: "ml" });
    expect(
      (await write("POST", `${ITEMS}/${hennessy.id}/archive`, { version: hennessy.version }))
        .status,
    ).toBe(200);
    const response = await write("POST", ITEMS, {
      name: "Hennessy VS",
      station: "bar",
      unit: "ml",
    });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      message:
        "There is already a stock item named Hennessy VS. It is archived: restore it instead",
      details: { reason: "name_taken", archived: true },
    });
    // Put back for the restore scenario below.
    const archived = await dataOf<StockItemView>(
      await read(`${ITEMS}/${hennessy.id}`, admin.cookie),
    );
    await write("POST", `${ITEMS}/${hennessy.id}/restore`, { version: archived.version });
  });

  it("a replayed add answers its first result and adds one item", async () => {
    const body = { name: "Meta beer", station: "bar", unit: "piece", category: "Beer" };
    const first = await write("POST", ITEMS, body, admin.cookie, "stock-items-replay");
    const again = await write("POST", ITEMS, body, admin.cookie, "stock-items-replay");
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await dataOf(again)).toEqual(await dataOf(first));
    expect(await db.stockItem.count({ where: { name: "Meta beer" } })).toBe(1);
  });
});

describe("editing a stock item (D12)", () => {
  it("Loss change audited: both values in lossBp, the version bumped, signalled on the station", async () => {
    const draft = await add({ name: "Dashen draft", station: "bar", unit: "ml", lossPercent: 12 });
    const { heard, stop } = listen(["bar", "kitchen"]);
    const response = await write("PATCH", `${ITEMS}/${draft.id}`, {
      version: draft.version,
      lossPercent: 10,
    });
    stop();
    expect(response.status).toBe(200);
    expect(await dataOf<StockItemView>(response)).toMatchObject({
      lossPercent: 10,
      version: draft.version + 1,
    });
    expect(heard).toEqual([["bar", { type: "stock.changed", id: draft.id }]]);
    const [entry] = await entriesOf("stock.item-changed", draft.id);
    expect(entry).toMatchObject({
      actorId: admin.id,
      before: { lossBp: 1200 },
      after: { lossBp: 1000 },
    });
  });

  it("refuses an old version with record_changed", async () => {
    const tej = await add({ name: "Tej", station: "bar", unit: "ml" });
    await write("PATCH", `${ITEMS}/${tej.id}`, { version: tej.version, lowAt: 1000 });
    const stale = await write("PATCH", `${ITEMS}/${tej.id}`, { version: tej.version, lowAt: 2000 });
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");
  });

  it("an edit that changes nothing writes nothing and keeps the version", async () => {
    const ambo = await add({ name: "Ambo water", station: "bar", unit: "piece", lowAt: 12 });
    const response = await write("PATCH", `${ITEMS}/${ambo.id}`, { version: 0, lowAt: 12 });
    expect(response.status).toBe(200);
    expect((await dataOf<StockItemView>(response)).version).toBe(0);
    expect(await entriesOf("stock.item-changed", ambo.id)).toHaveLength(0);
  });

  it("Station change once in use: refused with in_use once it has stock, allowed before", async () => {
    const berbere = await add({ name: "Berbere", station: "kitchen", unit: "g" });
    const moved = await write("PATCH", `${ITEMS}/${berbere.id}`, {
      version: berbere.version,
      station: "bar",
      unit: "ml",
    });
    expect(moved.status).toBe(200);
    const back = await dataOf<StockItemView>(moved);
    const restored = await dataOf<StockItemView>(
      await write("PATCH", `${ITEMS}/${berbere.id}`, {
        version: back.version,
        station: "kitchen",
        unit: "g",
      }),
    );

    await receive(berbere.id, 2_000);
    const response = await write("PATCH", `${ITEMS}/${berbere.id}`, {
      version: restored.version,
      station: "bar",
    });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "conflict",
      message: "The station and unit cannot change once the item has stock or is in a recipe",
      details: { reason: "in_use" },
    });
    // Other fields still change.
    const renamed = await write("PATCH", `${ITEMS}/${berbere.id}`, {
      version: restored.version,
      station: "kitchen",
      category: "Spices",
    });
    expect(renamed.status).toBe(200);
  });

  it("refuses a unit change once the item is in a recipe", async () => {
    const lime = await add({ name: "Lime", station: "bar", unit: "piece" });
    await inRecipe("Lime soda", lime.id, 1);
    const response = await write("PATCH", `${ITEMS}/${lime.id}`, { version: 0, unit: "g" });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toEqual({ reason: "in_use" });
  });

  it("refuses a name another item has, and an edit of an archived item", async () => {
    const vodka = await add({ name: "Smirnoff", station: "bar", unit: "ml" });
    const taken = await write("PATCH", `${ITEMS}/${vodka.id}`, { version: 0, name: "injera" });
    expect(taken.status).toBe(409);
    expect(await errorOf(taken)).toMatchObject({
      message: "There is already a stock item named Injera",
      details: { reason: "name_taken", archived: false },
    });

    const archived = await dataOf<StockItemView>(
      await write("POST", `${ITEMS}/${vodka.id}/archive`, { version: 0 }),
    );
    const response = await write("PATCH", `${ITEMS}/${vodka.id}`, {
      version: archived.version,
      lowAt: 10,
    });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      message: "This stock item is archived",
      details: { reason: "archived" },
    });
  });
});

describe("archive and restore (D12)", () => {
  it("Archive a discontinued spirit: off the list, its movements kept, audited and signalled", async () => {
    const remy = await add({
      name: "Remy Martin",
      station: "bar",
      unit: "ml",
      packSize: 700,
      packLabel: "bottle",
    });
    await receive(remy.id, 1_400);
    const { heard, stop } = listen(["bar", "kitchen"]);
    const response = await write("POST", `${ITEMS}/${remy.id}/archive`, { version: remy.version });
    stop();
    expect(response.status).toBe(200);
    const archived = await dataOf<StockItemView>(response);
    expect(archived).toMatchObject({ onHand: 1_400, version: remy.version + 1 });
    expect(archived.archivedAt).not.toBeNull();
    expect(heard).toEqual([["bar", { type: "stock.changed", id: remy.id }]]);

    expect(names(await list(admin.cookie))).not.toContain("Remy Martin");
    expect(names(await list(admin.cookie, "?archived=true"))).toContain("Remy Martin");
    expect(await db.stockMovement.count({ where: { stockItemId: remy.id } })).toBe(1);
    const [entry] = await entriesOf("stock.item-archived", remy.id);
    expect(entry).toMatchObject({
      actorId: admin.id,
      before: { archivedAt: null },
      after: { archivedAt: archived.archivedAt },
    });
  });

  it("Archive an item still in a recipe: refused, naming the serves", async () => {
    const campari = await add({ name: "Campari", station: "bar", unit: "ml" });
    await inRecipe("Negroni", campari.id);
    const response = await write("POST", `${ITEMS}/${campari.id}/archive`, { version: 0 });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "conflict",
      message: "Remove it from these recipes first: Negroni",
      details: { reason: "in_recipes", serves: [{ itemName: "Negroni", serveName: "Regular" }] },
    });
    const item = await dataOf<StockItemView>(await read(`${ITEMS}/${campari.id}`, admin.cookie));
    expect(item).toMatchObject({ archivedAt: null, version: 0, recipeCount: 1 });
  });

  it("a retired serve's recipe does not block archiving", async () => {
    const aperol = await add({ name: "Aperol", station: "bar", unit: "ml" });
    const spritz = await inRecipe("Old spritz", aperol.id);
    await db.menuServe.update({ where: { id: spritz.serveId }, data: { retiredAt: new Date() } });
    const before = await dataOf<StockItemView>(await read(`${ITEMS}/${aperol.id}`, admin.cookie));
    expect(before.recipeCount).toBe(0);
    const response = await write("POST", `${ITEMS}/${aperol.id}/archive`, { version: 0 });
    expect(response.status).toBe(200);
  });

  it("Restore an archived item: back on the bar list with what it had, audited", async () => {
    const hennessy = await db.stockItem.findUniqueOrThrow({ where: { name: "Hennessy VS" } });
    await receive(hennessy.id, 2_100);
    const current = await dataOf<StockItemView>(
      await write("POST", `${ITEMS}/${hennessy.id}/archive`, { version: hennessy.version }),
    );
    expect(names(await list(bartender.cookie))).not.toContain("Hennessy VS");

    const { heard, stop } = listen(["bar", "kitchen"]);
    const response = await write("POST", `${ITEMS}/${hennessy.id}/restore`, {
      version: current.version,
    });
    stop();
    expect(response.status).toBe(200);
    expect(await dataOf<StockItemView>(response)).toMatchObject({
      archivedAt: null,
      onHand: 2_100,
    });
    expect(heard).toEqual([["bar", { type: "stock.changed", id: hennessy.id }]]);
    const bar = await list(bartender.cookie);
    expect(bar.items.find((item) => item.id === hennessy.id)?.onHand).toBe(2_100);
    const restores = await entriesOf("stock.item-restored", hennessy.id);
    expect(restores.at(-1)).toMatchObject({
      actorId: admin.id,
      before: { archivedAt: current.archivedAt },
      after: { archivedAt: null },
    });
  });

  it("refuses an old version, and answers an item already in that state as it is", async () => {
    const gin = await add({ name: "Gordon's", station: "bar", unit: "ml" });
    const stale = await write("POST", `${ITEMS}/${gin.id}/archive`, { version: 7 });
    expect((await errorOf(stale)).code).toBe("record_changed");
    const restore = await write("POST", `${ITEMS}/${gin.id}/restore`, { version: 0 });
    expect(restore.status).toBe(200);
    expect(await dataOf<StockItemView>(restore)).toMatchObject({ archivedAt: null, version: 0 });
    expect(await entriesOf("stock.item-restored", gin.id)).toHaveLength(0);
  });
});

describe("who sees stock (D10, D14, D16)", () => {
  it("Kitchen opens stock: only kitchen items; the bartender only bar items; admin both", async () => {
    const kitchenList = await list(kitchen.cookie);
    expect(kitchenList.items.length).toBeGreaterThan(0);
    expect(kitchenList.items.every((item) => item.station === "kitchen")).toBe(true);
    const barList = await list(bartender.cookie);
    expect(barList.items.every((item) => item.station === "bar")).toBe(true);
    const all = await list(admin.cookie);
    expect(all.items.length).toBe(kitchenList.items.length + barList.items.length);
    expect(names(await list(admin.cookie, "?station=kitchen"))).toEqual(names(kitchenList));
  });

  it("a bartender asking for station=kitchen, or for a kitchen item, gets 403 out-of-scope", async () => {
    const injera = await db.stockItem.findUniqueOrThrow({ where: { name: "Injera" } });
    const before = (await deniedReasons(bartender.id)).length;
    expect((await read(`${ITEMS}?station=kitchen`, bartender.cookie)).status).toBe(403);
    expect((await read(`${ITEMS}/${injera.id}`, bartender.cookie)).status).toBe(403);
    expect((await deniedReasons(bartender.id)).slice(before)).toEqual([
      "out-of-scope",
      "out-of-scope",
    ]);
    expect((await read(`${ITEMS}/${injera.id}`, kitchen.cookie)).status).toBe(200);
  });

  it("Waiter tries the stock screen: refused, as is the cashier; a bartender may not add", async () => {
    for (const person of [waiter, cashier]) {
      const before = (await deniedReasons(person.id)).length;
      expect((await read(ITEMS, person.cookie)).status).toBe(403);
      expect((await deniedReasons(person.id)).slice(before)).toEqual(["not-granted"]);
    }
    const response = await write(
      "POST",
      ITEMS,
      { name: "Sneaky", station: "bar", unit: "ml" },
      bartender.cookie,
    );
    expect(response.status).toBe(403);
  });

  it("an unknown id is not_found, a malformed one too", async () => {
    for (const id of ["00000000-0000-4000-8000-00000000dead", "not-an-id"]) {
      const response = await read(`${ITEMS}/${id}`, admin.cookie);
      expect(response.status).toBe(404);
      expect(await errorOf(response)).toMatchObject({
        code: "not_found",
        message: "No such stock item",
      });
    }
    const patchUnknown = await write("PATCH", `${ITEMS}/00000000-0000-4000-8000-00000000dead`, {
      version: 0,
      lowAt: 1,
    });
    expect(patchUnknown.status).toBe(404);
    const archiveUnknown = await write(
      "POST",
      `${ITEMS}/00000000-0000-4000-8000-00000000dead/archive`,
      { version: 0 },
    );
    expect(archiveUnknown.status).toBe(404);
  });
});

describe("the list and one item (D11, D14)", () => {
  const johnnieId = async () =>
    (await db.stockItem.findUniqueOrThrow({ where: { name: "Johnnie Walker Black" } })).id;
  const one = async (id: string, cookie = bartender.cookie) =>
    dataOf<StockItemView>(await read(`${ITEMS}/${id}`, cookie));

  it("shows no day before any business day", async () => {
    expect((await list(admin.cookie)).day).toBeNull();
  });

  it("Spirit on hand: 4,160 ml with a 750 ml bottle is 5 bottles + 410 ml", async () => {
    const id = await johnnieId();
    await receive(id, 4_160);
    expect(await one(id)).toMatchObject({
      onHand: 4_160,
      packs: { whole: 5, rest: 410 },
      low: false,
    });
  });

  it("Low list first: low items first, then by category (none last), then name", async () => {
    const stocked = async (name: string, fields: Record<string, unknown>, amount: number) => {
      const item = await add({ name, station: "kitchen", unit: "g", ...fields });
      await receive(item.id, amount);
    };
    await stocked("Shiro", { category: "Pulses", lowAt: 500 }, 400);
    await stocked("Butter", { lowAt: 100 }, 50);
    await stocked("Teff flour", { category: "Grains" }, 5_000);
    await stocked("Onions", { category: "Vegetables" }, 1_000);
    await stocked("Lentils", { category: "Pulses" }, 3_000);
    await stocked("Salt", {}, 1_000);
    await stocked("chickpeas", { category: "Pulses", lowAt: 1_000 }, 1_000);
    const mine = new Set([
      "Shiro",
      "Butter",
      "Teff flour",
      "Onions",
      "Lentils",
      "Salt",
      "chickpeas",
    ]);

    const { items } = await list(kitchen.cookie);
    const lowCount = items.filter((item) => item.low).length;
    expect(items.slice(0, lowCount).every((item) => item.low)).toBe(true);
    expect(items.map((item) => item.name).filter((name) => mine.has(name))).toEqual([
      "chickpeas",
      "Shiro",
      "Butter",
      "Teff flour",
      "Lentils",
      "Onions",
      "Salt",
    ]);
  });

  it("counts the listed items never counted (D22's warning)", async () => {
    const before = await list(kitchen.cookie);
    expect(before.neverCounted).toBe(before.items.length);
    const shiro = await db.stockItem.findUniqueOrThrow({ where: { name: "Shiro" } });
    await db.stockItem.update({ where: { id: shiro.id }, data: { countedAt: new Date() } });
    const after = await list(kitchen.cookie);
    expect(after.neverCounted).toBe(before.neverCounted - 1);
    expect(after.items.find((item) => item.id === shiro.id)?.countedAt).not.toBeNull();
  });

  it("with no day open, shows the last closed day with its date and its figures", async () => {
    const id = await johnnieId();
    const eleventh = await day("2026-12-11", "closed", new Date("2026-12-12T03:00:00Z"));
    const twelfth = await day("2026-12-12", "closed", new Date("2026-12-13T03:00:00Z"));
    await pour(id, 40, eleventh.id);
    await pour(id, 80, twelfth.id);
    await waste(id, 25, twelfth.id);
    const answer = await list(bartender.cookie);
    expect(answer.day).toEqual({ businessDate: "2026-12-12", open: false });
    expect(answer.items.find((item) => item.id === id)).toMatchObject({
      usedToday: 80,
      wasteToday: 25,
    });
  });

  it("Bartender checks a bottle: 12 singles and 40 ml of waste on the open day", async () => {
    const id = await johnnieId();
    const thirteenth = await day("2026-12-13", "open");
    for (let single = 0; single < 12; single++) await pour(id, 40, thirteenth.id);
    await waste(id, 40, thirteenth.id);
    // A delivery before the day opened is in no day's figures.
    await receive(id, 750);

    const answer = await list(bartender.cookie);
    expect(answer.day).toEqual({ businessDate: "2026-12-13", open: true });
    expect(answer.items.find((item) => item.id === id)).toMatchObject({
      usedToday: 480,
      wasteToday: 40,
    });
    expect(await one(id)).toMatchObject({ usedToday: 480, wasteToday: 40 });
  });

  it("Pour after midnight: at 01:00 with 13 December's day still open, it counts in 13 December's", async () => {
    const id = await johnnieId();
    const thirteenth = await db.businessDay.findFirstOrThrow({ where: { status: "open" } });
    // 01:00 on 14 December in Addis Ababa (UTC+3).
    const night = new Date("2026-12-13T22:00:00Z");
    vi.spyOn(clock, "now").mockReturnValue(night);
    await pour(id, 40, thirteenth.id);

    const last = await db.stockMovement.findFirstOrThrow({
      where: { stockItemId: id },
      orderBy: { id: "desc" },
    });
    expect(last).toMatchObject({ kind: "consume", at: night, businessDayId: thirteenth.id });
    const answer = await list(bartender.cookie);
    expect(answer.day).toEqual({ businessDate: "2026-12-13", open: true });
    expect(answer.items.find((item) => item.id === id)?.usedToday).toBe(520);
  });
});
