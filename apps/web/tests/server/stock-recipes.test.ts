import { randomUUID } from "node:crypto";
import type { MenuItemView, RecipeList } from "@waldo/contracts";
import { counterServe, type ServiceHooks } from "@waldo/core/service";
import { applyMovements, ticketUse, type LedgerCtx } from "@waldo/core/stock";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { guard } from "@/server/auth";
import { contextFor } from "@/server/context";
import { db } from "@/server/db";
import { auditEntries, putFlag, signedInStaff } from "./helpers";
import { addCategory, addItem } from "./menu-helpers";
import {
  approve,
  call,
  dataOf,
  errorOf,
  listen,
  openDay,
  openTab,
  sendRound,
} from "./service-helpers";

/**
 * Recipes per serve (FEATURE-0903; EPIC-09/D5, D9, D15 to D18; stock-usage
 * spec "Recipes per serve", "Recipe changes apply forward", "Automatic sold
 * out"), through the mounted API with the `stock` flag on: the read of an
 * item's serves, the save with its refusals, the serve's version bumped
 * through `menu`, the audit entry, the signals, the sold out worked out
 * again, and the route's permission and `Idempotency-Key`.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "stock-recipes-boss@example.et");
const bartender = await signedInStaff("bartender", "stock-recipes-bar@example.et");
const cashier = await signedInStaff("cashier", "stock-recipes-cashier@example.et");

const flagged = await putFlag("stock", { defaultValue: true }, admin.cookie);
if (flagged.status !== 200) throw new Error(`The stock flag answered ${flagged.status}`);

const readRecipes = (itemId: string, cookie = admin.cookie) =>
  call("GET", `/api/v1/stock/recipes?itemId=${itemId}`, cookie);
const saveRecipe = (
  serveId: string,
  version: number,
  components: { stockItemId: string; quantity: number }[],
  options: { cookie?: string; key?: string } = {},
) =>
  call(
    "PUT",
    `/api/v1/stock/recipes/${serveId}`,
    options.cookie ?? admin.cookie,
    { version, components },
    options.key,
  );

let made = 0;
/** A menu item with the serves named, each at 100 ETB. */
async function item(
  name: string,
  station: "bar" | "kitchen",
  serves: string[],
): Promise<MenuItemView> {
  made += 1;
  const category = await addCategory(admin.cookie, `Recipes ${made}`);
  return addItem(admin.cookie, {
    categoryId: category.id,
    name,
    station,
    serves: serves.map((serve) => ({ name: serve, price: 10_000 })),
  });
}
const serveOf = (menuItem: MenuItemView, name: string) =>
  menuItem.serves.find((serve) => serve.name === name)!;

/** A stock item straight in the database, as FEATURE-0902's add would leave it. */
function stockItem(
  name: string,
  fields: {
    station?: "bar" | "kitchen";
    unit?: "ml" | "g" | "piece";
    onHand?: number;
    lossBp?: number;
    archived?: boolean;
  } = {},
) {
  return db.stockItem.create({
    data: {
      name,
      station: fields.station ?? "bar",
      unit: fields.unit ?? "ml",
      onHand: fields.onHand ?? 0,
      lossBp: fields.lossBp ?? 0,
      archivedAt: fields.archived ? new Date() : null,
    },
  });
}

const versionOf = async (serveId: string) =>
  (await db.menuServe.findUniqueOrThrow({ where: { id: serveId } })).version;
const componentsOf = (serveId: string) =>
  db.serveComponent.findMany({
    where: { serveId },
    select: { stockItemId: true, quantity: true },
    orderBy: { stockItemId: "asc" },
  });
const reasonOf = async (itemId: string) =>
  (await db.menuItem.findUniqueOrThrow({ where: { id: itemId } })).soldOutReason;

/**
 * A stand-in for FEATURE-0904's `useForTicket`, built from the base's
 * pieces: the ticket's recipes as they are when it becomes ready, through
 * `ticketUse` and `applyMovements`.
 */
const hooks: ServiceHooks = {
  ticketPrepared: async (ctx, tx, ticket) => {
    const components = await tx.serveComponent.findMany({
      where: { serveId: { in: ticket.lines.map((line) => line.serveId) } },
      select: { serveId: true, stockItemId: true, quantity: true, stockItem: true },
    });
    const used = ticketUse(
      ticket.lines,
      components.map((component) => ({ ...component, lossBp: component.stockItem.lossBp })),
    );
    const ledger: LedgerCtx = { ...ctx, stockTracking: async () => true };
    await applyMovements(
      ledger,
      tx,
      used.map(({ stockItemId, amount }) => ({
        stockItemId,
        kind: "consume",
        quantity: -amount,
        ticketId: ticket.id,
        actorId: ctx.actor.id,
        businessDayId: ticket.businessDayId,
      })),
    );
  },
};

await openDay(cashier.cookie);
const bartenderCtx = contextFor(await guard.requirePrincipal(bartender.headers));

/** A bar ticket for `quantity` of the serve on the bartender's own tab, approved and queued. */
async function queuedTicket(serveId: string, quantity: number): Promise<string> {
  const tab = await openTab(`Recipes tab ${randomUUID().slice(0, 6)}`, bartender.cookie);
  const roundId = await sendRound(tab.id, [[serveId, quantity]], bartender.cookie);
  await approve(roundId, cashier.cookie);
  return (await db.ticket.findFirstOrThrow({ where: { roundId, station: "bar" } })).id;
}
/** Serves the ticket at the counter from `queued`, which uses its stock through `hooks`. */
const serveAtCounter = async (ticketId: string) =>
  (await counterServe(bartenderCtx, hooks, ticketId)).ok;

describe("the recipe read and save (D9)", () => {
  it("sets a single and a double of whisky and reads each serve's recipe (spec 'Single and double whisky')", async () => {
    const jw = await stockItem("Johnnie Walker Black", { onHand: 200 });
    const whisky = await item("Johnnie Walker Black", "bar", ["Single", "Double"]);
    const single = serveOf(whisky, "Single");
    const double = serveOf(whisky, "Double");

    const unset = await dataOf<RecipeList>(await readRecipes(whisky.id));
    expect(unset).toEqual({
      item: { id: whisky.id, name: "Johnnie Walker Black", station: "bar" },
      serves: [
        { serveId: single.id, name: "Single", components: [], left: null, version: 0 },
        { serveId: double.id, name: "Double", components: [], left: null, version: 0 },
      ],
    });

    const live = listen(["bar", "floor", "cashier", "kitchen"]);
    const first = await saveRecipe(single.id, 0, [{ stockItemId: jw.id, quantity: 40 }]);
    expect(first.status).toBe(200);
    const second = await saveRecipe(double.id, 0, [{ stockItemId: jw.id, quantity: 80 }]);
    expect(second.status).toBe(200);
    live.stop();

    const component = (quantity: number) => ({
      stockItemId: jw.id,
      name: "Johnnie Walker Black",
      unit: "ml",
      archived: false,
      quantity,
    });
    const saved = {
      item: { id: whisky.id, name: "Johnnie Walker Black", station: "bar" },
      serves: [
        { serveId: single.id, name: "Single", components: [component(40)], left: 5, version: 1 },
        { serveId: double.id, name: "Double", components: [component(80)], left: 2, version: 1 },
      ],
    };
    // The save answers the item's recipes as saved, as the read does.
    expect(await dataOf<RecipeList>(second)).toEqual(saved);
    expect(await dataOf<RecipeList>(await readRecipes(whisky.id))).toEqual(saved);

    // `stock.changed` for the stock item on its station and the ordering screens (D17).
    const event = { type: "stock.changed", id: jw.id };
    for (const topic of ["bar", "floor", "cashier"] as const) {
      expect(
        live.heard.filter(([at, heard]) => at === topic && heard.type === "stock.changed"),
      ).toEqual([
        [topic, event],
        [topic, event],
      ]);
    }
    expect(live.heard.some(([topic]) => topic === "kitchen")).toBe(false);

    // `menu.recipe-changed` on the menu item, the serve in `metadata` (D18).
    const entries = await auditEntries("menu.recipe-changed", admin.id);
    const ofWhisky = entries.filter((entry) => entry.entityId === whisky.id);
    expect(ofWhisky).toHaveLength(2);
    expect(ofWhisky[0]).toMatchObject({
      entityType: "menu-item",
      metadata: { serveId: single.id },
      before: { serve: "Single", components: [] },
      after: {
        serve: "Single",
        components: [
          { stockItemId: jw.id, name: "Johnnie Walker Black", quantity: 40, unit: "ml" },
        ],
      },
    });
  });

  it("sets a dish with several ingredients (spec 'Dish with several ingredients')", async () => {
    const injera = await stockItem("Injera", { station: "kitchen", unit: "piece", onHand: 30 });
    const berbere = await stockItem("Berbere", { station: "kitchen", unit: "g", onHand: 1_000 });
    const kibbeh = await stockItem("Niter kibbeh", {
      station: "kitchen",
      unit: "g",
      onHand: 500,
      lossBp: 1_000,
    });
    const firfir = await item("Firfir", "kitchen", ["Regular"]);
    const regular = serveOf(firfir, "Regular");

    const live = listen(["kitchen", "floor", "cashier", "bar"]);
    const response = await saveRecipe(regular.id, 0, [
      { stockItemId: injera.id, quantity: 2 },
      { stockItemId: berbere.id, quantity: 10 },
      { stockItemId: kibbeh.id, quantity: 20 },
    ]);
    live.stop();
    expect(response.status).toBe(200);

    const read = await dataOf<RecipeList>(await readRecipes(firfir.id));
    expect(read.item).toEqual({ id: firfir.id, name: "Firfir", station: "kitchen" });
    expect(read.serves).toHaveLength(1);
    expect(read.serves[0]!.components).toEqual([
      { stockItemId: berbere.id, name: "Berbere", unit: "g", archived: false, quantity: 10 },
      { stockItemId: injera.id, name: "Injera", unit: "piece", archived: false, quantity: 2 },
      { stockItemId: kibbeh.id, name: "Niter kibbeh", unit: "g", archived: false, quantity: 20 },
    ]);
    // 30 injera make 15; 1,000 g berbere 100; 500 g kibbeh at 22 g with loss 22.
    expect(read.serves[0]!.left).toBe(15);
    expect(await componentsOf(regular.id)).toHaveLength(3);

    for (const id of [injera.id, berbere.id, kibbeh.id]) {
      expect(live.heard).toContainEqual(["kitchen", { type: "stock.changed", id }]);
      expect(live.heard).toContainEqual(["floor", { type: "stock.changed", id }]);
    }
    expect(live.heard.some(([topic]) => topic === "bar")).toBe(false);
  });

  it("refuses kitchen stock in a bar drink and bar stock in a dish (spec 'Station mismatch')", async () => {
    const lime = await stockItem("Lime", { station: "kitchen", unit: "piece", onHand: 50 });
    const rum = await stockItem("White rum", { onHand: 3_000 });
    const mojito = await item("Mojito", "bar", ["Regular"]);
    const salad = await item("Rum salad", "kitchen", ["Regular"]);

    const atBar = await saveRecipe(serveOf(mojito, "Regular").id, 0, [
      { stockItemId: rum.id, quantity: 50 },
      { stockItemId: lime.id, quantity: 1 },
    ]);
    expect(atBar.status).toBe(422);
    expect(await atBar.json()).toMatchObject({
      error: {
        code: "validation",
        message: "Lime is kitchen stock; a bar drink can only use bar stock",
        details: {
          fields: [
            {
              field: "components.1.stockItemId",
              messages: ["Lime is kitchen stock; a bar drink can only use bar stock"],
            },
          ],
        },
      },
    });

    const inKitchen = await saveRecipe(serveOf(salad, "Regular").id, 0, [
      { stockItemId: rum.id, quantity: 10 },
    ]);
    expect(inKitchen.status).toBe(422);
    expect((await errorOf(inKitchen)).message).toBe(
      "White rum is bar stock; a kitchen dish can only use kitchen stock",
    );

    // Nothing saved: no rows, the version kept, no audit entry.
    expect(await componentsOf(serveOf(mojito, "Regular").id)).toEqual([]);
    expect(await versionOf(serveOf(mojito, "Regular").id)).toBe(0);
    const entries = await auditEntries("menu.recipe-changed", admin.id);
    expect(entries.some((entry) => [mojito.id, salad.id].includes(entry.entityId!))).toBe(false);
  });

  it("refuses an archived stock item (spec 'Archived stock item in a recipe')", async () => {
    const hennessy = await stockItem("Hennessy VS", { onHand: 700, archived: true });
    const cognac = await item("Hennessy VS", "bar", ["Single"]);
    const response = await saveRecipe(serveOf(cognac, "Single").id, 0, [
      { stockItemId: hennessy.id, quantity: 40 },
    ]);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: {
        code: "validation",
        details: {
          fields: [{ field: "components.0.stockItemId", messages: ["Hennessy VS is archived"] }],
        },
      },
    });
    expect(await componentsOf(serveOf(cognac, "Single").id)).toEqual([]);
  });

  it("refuses an unknown stock item and a stock item twice, each on its own component", async () => {
    const gin = await stockItem("Recipes gin", { onHand: 1_000 });
    const tonic = await stockItem("Recipes tonic", { onHand: 1_000 });
    const gt = await item("Gin and tonic", "bar", ["Regular"]);
    const regular = serveOf(gt, "Regular");

    const response = await saveRecipe(regular.id, 0, [
      { stockItemId: gin.id, quantity: 50 },
      { stockItemId: randomUUID(), quantity: 1 },
      { stockItemId: tonic.id, quantity: 150 },
      { stockItemId: gin.id, quantity: 25 },
    ]);
    expect(response.status).toBe(422);
    expect((await response.json()).error.details.fields).toEqual([
      { field: "components.1.stockItemId", messages: ["Choose a stock item from the list"] },
      {
        field: "components.3.stockItemId",
        messages: ["Recipes gin is already in the recipe"],
      },
    ]);
    expect(await componentsOf(regular.id)).toEqual([]);

    // The schema's own limits: a quantity out of range, and more than 20 items.
    const zero = await saveRecipe(regular.id, 0, [{ stockItemId: gin.id, quantity: 0 }]);
    expect(zero.status).toBe(422);
    expect((await zero.json()).error.details.fields).toEqual([
      {
        field: "components.0.quantity",
        messages: ["Enter the amount as a whole number from 1 to 100,000"],
      },
    ]);
    const many = await saveRecipe(
      regular.id,
      0,
      Array.from({ length: 21 }, () => ({ stockItemId: randomUUID(), quantity: 1 })),
    );
    expect(many.status).toBe(422);
    expect((await errorOf(many)).details).toEqual({
      fields: [{ field: "components", messages: ["A recipe has at most 20 stock items"] }],
    });
  });

  it("refuses a retired serve as serve_retired, an old version as record_changed, and an unknown serve or item", async () => {
    const vodka = await stockItem("Recipes vodka", { onHand: 2_000 });
    const shot = await item("Vodka", "bar", ["Single", "Double"]);
    const single = serveOf(shot, "Single");
    const double = serveOf(shot, "Double");
    const retired = await call(
      "POST",
      `/api/v1/menu/items/${shot.id}/serves/${double.id}/retire`,
      admin.cookie,
      {},
    );
    expect(retired.status).toBe(200);

    const onRetired = await saveRecipe(double.id, 0, [{ stockItemId: vodka.id, quantity: 80 }]);
    expect(onRetired.status).toBe(409);
    expect(await errorOf(onRetired)).toEqual({
      code: "conflict",
      message: "This serve is retired, so its recipe cannot change",
      details: { reason: "serve_retired" },
    });
    // A retired serve is not read.
    const read = await dataOf<RecipeList>(await readRecipes(shot.id));
    expect(read.serves.map((serve) => serve.serveId)).toEqual([single.id]);

    expect((await saveRecipe(single.id, 0, [{ stockItemId: vodka.id, quantity: 40 }])).status).toBe(
      200,
    );
    const stale = await saveRecipe(single.id, 0, [{ stockItemId: vodka.id, quantity: 35 }]);
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");
    expect(await componentsOf(single.id)).toEqual([{ stockItemId: vodka.id, quantity: 40 }]);
    expect(await versionOf(single.id)).toBe(1);

    // A rename bumps the same version, so a recipe read before it is stale too.
    const renamed = await call(
      "PATCH",
      `/api/v1/menu/items/${shot.id}/serves/${single.id}`,
      admin.cookie,
      { name: "Shot", price: 10_000, version: 1 },
    );
    expect(renamed.status).toBe(200);
    expect((await saveRecipe(single.id, 1, [{ stockItemId: vodka.id, quantity: 35 }])).status).toBe(
      409,
    );

    const unknownServe = await saveRecipe(randomUUID(), 0, []);
    expect(unknownServe.status).toBe(404);
    expect((await errorOf(unknownServe)).message).toBe("No such serve");
    const notAnId = await saveRecipe("not-an-id", 0, []);
    expect(notAnId.status).toBe(404);
    const unknownItem = await readRecipes(randomUUID());
    expect(unknownItem.status).toBe(404);
    expect((await errorOf(unknownItem)).message).toBe("No such menu item");
  });

  it("writes no audit entry for a save that changes nothing, and still bumps the version", async () => {
    const beer = await stockItem("Recipes lager", { onHand: 10_000 });
    const pint = await item("Recipes pint", "bar", ["Regular"]);
    const regular = serveOf(pint, "Regular");
    expect(
      (await saveRecipe(regular.id, 0, [{ stockItemId: beer.id, quantity: 500 }])).status,
    ).toBe(200);
    expect(
      (await saveRecipe(regular.id, 1, [{ stockItemId: beer.id, quantity: 500 }])).status,
    ).toBe(200);
    expect(await versionOf(regular.id)).toBe(2);
    const entries = await auditEntries("menu.recipe-changed", admin.id);
    expect(entries.filter((entry) => entry.entityId === pint.id)).toHaveLength(1);
  });
});

describe("a recipe change applies forward (spec 'Pour size changed mid-shift')", () => {
  it("keeps the ten singles poured at 40 ml and pours later ones at 35 ml", async () => {
    const jameson = await stockItem("Jameson", { onHand: 2_000 });
    const whiskey = await item("Jameson", "bar", ["Single"]);
    const single = serveOf(whiskey, "Single");
    expect(
      (await saveRecipe(single.id, 0, [{ stockItemId: jameson.id, quantity: 40 }])).status,
    ).toBe(200);

    const earlier = await queuedTicket(single.id, 10);
    expect(await serveAtCounter(earlier)).toBe(true);
    expect(
      (await saveRecipe(single.id, 1, [{ stockItemId: jameson.id, quantity: 35 }])).status,
    ).toBe(200);
    const later = await queuedTicket(single.id, 2);
    expect(await serveAtCounter(later)).toBe(true);

    const used = await db.stockMovement.findMany({
      where: { stockItemId: jameson.id, kind: "consume" },
      select: { ticketId: true, quantity: true },
    });
    expect(used).toHaveLength(2);
    expect(used).toContainEqual({ ticketId: earlier, quantity: -400 });
    expect(used).toContainEqual({ ticketId: later, quantity: -70 });
    expect((await db.stockItem.findUniqueOrThrow({ where: { id: jameson.id } })).onHand).toBe(
      2_000 - 400 - 70,
    );
  });
});

describe("the lock order (D1)", () => {
  // Stock items, then the menu item, then the serve: as the ledger and
  // `retireServe` take them, so none of these races can deadlock.
  it("saves a recipe while another serve of the item is retired", async () => {
    const vermouth = await stockItem("Recipes vermouth", { onHand: 5_000 });
    for (let round = 0; round < 5; round += 1) {
      const martini = await item(`Martini ${round}`, "bar", ["Regular", "Large", "Small"]);
      const [saved, retired] = await Promise.all([
        saveRecipe(serveOf(martini, "Regular").id, 0, [{ stockItemId: vermouth.id, quantity: 20 }]),
        call(
          "POST",
          `/api/v1/menu/items/${martini.id}/serves/${serveOf(martini, "Large").id}/retire`,
          admin.cookie,
          {},
        ),
      ]);
      expect([saved.status, retired.status]).toEqual([200, 200]);
    }
  });

  it("saves a recipe while a pour of its stock sells the item out", async () => {
    for (let round = 0; round < 3; round += 1) {
      const campari = await stockItem(`Recipes race Campari ${round}`, { onHand: 30 });
      const negroni = await item(`Race Negroni ${round}`, "bar", ["Regular", "Large"]);
      const regular = serveOf(negroni, "Regular");
      const large = serveOf(negroni, "Large");
      expect(
        (await saveRecipe(regular.id, 0, [{ stockItemId: campari.id, quantity: 30 }])).status,
      ).toBe(200);
      expect(
        (await saveRecipe(large.id, 0, [{ stockItemId: campari.id, quantity: 45 }])).status,
      ).toBe(200);
      const ticket = await queuedTicket(regular.id, 1);

      // The pour empties Campari, which sells Negroni out (stock, then item);
      // the save locks Campari, then Negroni, then its serve.
      const [poured, saved] = await Promise.all([
        serveAtCounter(ticket),
        saveRecipe(large.id, 1, [{ stockItemId: campari.id, quantity: 40 }]),
      ]);
      expect(poured).toBe(true);
      expect(saved.status).toBe(200);
      expect(await reasonOf(negroni.id)).toBe("out_of_stock");
    }
  });
});

describe("the sold out worked out again after a save (D5)", () => {
  it("sells out an item once its last untracked serve gets an empty recipe, and makes it available when a recipe is emptied (spec 'Item with an untracked serve')", async () => {
    const campari = await stockItem("Recipes Campari", { onHand: 0 });
    const gin = await stockItem("Recipes Negroni gin", { onHand: 0 });
    const negroni = await item("Negroni", "bar", ["Regular", "Large"]);
    const regular = serveOf(negroni, "Regular");
    const large = serveOf(negroni, "Large");

    // One serve tracked and empty, one untracked: the item stays available.
    expect(
      (await saveRecipe(regular.id, 0, [{ stockItemId: campari.id, quantity: 30 }])).status,
    ).toBe(200);
    expect(await reasonOf(negroni.id)).toBeNull();

    // The last untracked serve gets a recipe of empty stock: sold out, for stock.
    const live = listen(["floor"]);
    expect(
      (
        await saveRecipe(large.id, 0, [
          { stockItemId: campari.id, quantity: 45 },
          { stockItemId: gin.id, quantity: 45 },
        ])
      ).status,
    ).toBe(200);
    live.stop();
    expect(await reasonOf(negroni.id)).toBe("out_of_stock");
    expect(live.heard).toContainEqual(["floor", { type: "menu.changed", id: negroni.id }]);
    const soldOut = await db.auditEntry.findMany({
      where: { action: "menu.sold-out", entityId: negroni.id },
    });
    expect(soldOut).toHaveLength(1);
    expect(soldOut[0]).toMatchObject({
      actorId: null,
      actorLabel: "Stock",
      reason: "Stock ran out: Recipes Campari, Recipes Negroni gin",
      metadata: { cause: "recipe" },
    });

    // Emptying a recipe untracks that serve: the item is available again.
    expect((await saveRecipe(regular.id, 1, [])).status).toBe(200);
    expect(await reasonOf(negroni.id)).toBeNull();
    expect(await componentsOf(regular.id)).toEqual([]);
    const available = await db.auditEntry.findMany({
      where: { action: "menu.available", entityId: negroni.id },
    });
    expect(available).toHaveLength(1);
    expect(available[0]).toMatchObject({ actorLabel: "Stock", metadata: { cause: "recipe" } });
    const read = await dataOf<RecipeList>(await readRecipes(negroni.id));
    expect(read.serves.map((serve) => serve.left)).toEqual([null, 0]);
  });

  it("leaves an item sold out by hand alone", async () => {
    const aperol = await stockItem("Recipes Aperol", { onHand: 0 });
    const spritz = await item("Spritz", "bar", ["Regular"]);
    const soldOut = await call("PUT", `/api/v1/menu/items/${spritz.id}/sold-out`, admin.cookie, {
      soldOut: true,
    });
    expect(soldOut.status).toBe(200);
    expect(await reasonOf(spritz.id)).toBe("manual");

    expect(
      (
        await saveRecipe(serveOf(spritz, "Regular").id, 0, [
          { stockItemId: aperol.id, quantity: 60 },
        ])
      ).status,
    ).toBe(200);
    expect(await reasonOf(spritz.id)).toBe("manual");
  });
});

describe("the routes (D16)", () => {
  it("refuses a bartender with 403 whatever the body", async () => {
    const whisky = await item("Recipes bar whisky", "bar", ["Single"]);
    const bad = await call(
      "PUT",
      `/api/v1/stock/recipes/${serveOf(whisky, "Single").id}`,
      bartender.cookie,
      { version: "x", components: "none" },
    );
    expect(bad.status).toBe(403);
    expect((await readRecipes(whisky.id, bartender.cookie)).status).toBe(403);
    expect((await readRecipes("nope", bartender.cookie)).status).toBe(403);
  });

  it("answers a replayed save with its first result", async () => {
    const rum = await stockItem("Recipes dark rum", { onHand: 1_000 });
    const daiquiri = await item("Daiquiri", "bar", ["Regular"]);
    const regular = serveOf(daiquiri, "Regular");
    const key = randomUUID();

    const first = await saveRecipe(regular.id, 0, [{ stockItemId: rum.id, quantity: 50 }], { key });
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    const again = await saveRecipe(regular.id, 0, [{ stockItemId: rum.id, quantity: 50 }], { key });
    expect(again.status).toBe(200);
    expect(again.headers.get("idempotent-replayed")).toBe("true");
    expect(await again.json()).toEqual(firstBody);
    expect(await versionOf(regular.id)).toBe(1);
    const entries = await auditEntries("menu.recipe-changed", admin.id);
    expect(entries.filter((entry) => entry.entityId === daiquiri.id)).toHaveLength(1);
  });
});
