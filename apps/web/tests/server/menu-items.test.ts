import type { MenuItemView } from "@waldo/contracts";
import { parseEtb } from "@waldo/shared";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, get, patch, post, signedInStaff } from "./helpers";
import { addCategory, addItem, dataOf, errorOf, put } from "./menu-helpers";

/**
 * Menu items, serves and prices (FEATURE-0203) through the mounted `/api`
 * route: items with at least one serve (3.1), serves (3.2), price changes
 * with the version check and audit (3.3), and ETB entry in santim (3.4).
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "menu-items-boss@example.et");
const cocktails = await addCategory(admin.cookie, "Item cocktails");
const spirits = await addCategory(admin.cookie, "Item spirits");

const adminList = async () => dataOf<MenuItemView[]>(await get("/api/v1/menu/items", admin.cookie));
const serveUrl = (item: MenuItemView, serveIndex = 0) =>
  `/api/v1/menu/items/${item.id}/serves/${item.serves[serveIndex]!.id}`;

async function addWhisky(name: string): Promise<MenuItemView> {
  return addItem(admin.cookie, {
    categoryId: spirits.id,
    name,
    station: "bar",
    serves: [
      { name: "Single", price: 25000 },
      { name: "Double", price: 48000 },
      { name: "Bottle", price: 520000 },
    ],
  });
}

describe("items (3.1)", () => {
  it("Add a drink: Mojito, Cocktails, 350 ETB, bar", async () => {
    const mojito = await addItem(admin.cookie, {
      categoryId: cocktails.id,
      name: "Mojito",
      station: "bar",
      price: 35000,
    });
    expect(mojito).toMatchObject({ categoryId: cocktails.id, station: "bar", version: 0 });
    // Item with one serve: one "Regular" serve, which waiters add in one tap.
    expect(mojito.serves.map(({ name, price }) => [name, price])).toEqual([["Regular", 35000]]);
    expect((await adminList()).find(({ id }) => id === mojito.id)?.categoryId).toBe(cocktails.id);

    const [entry] = await auditEntries("menu.item-created", admin.id);
    expect(entry).toMatchObject({
      entityType: "menu-item",
      entityId: mojito.id,
      after: { name: "Mojito", station: "bar", serves: [{ name: "Regular", price: 35000 }] },
    });
  });

  it("Missing station: the item is not saved and the station field is flagged", async () => {
    const response = await post(
      "/api/v1/menu/items",
      { categoryId: cocktails.id, name: "Stationless", price: 10000 },
      admin.cookie,
    );
    expect(response.status).toBe(422);
    expect(await errorOf(response)).toMatchObject({
      code: "validation",
      details: { fields: [{ field: "station", messages: ["Choose a station"] }] },
    });
    expect(await db.menuItem.count({ where: { name: "Stationless" } })).toBe(0);
  });

  it("edits with the version check, and refuses a name the category has", async () => {
    const item = await addItem(admin.cookie, {
      categoryId: cocktails.id,
      name: "Negroni",
      station: "bar",
      price: 42000,
    });
    const edit = {
      categoryId: cocktails.id,
      name: "Negroni Sbagliato",
      station: "bar",
      description: "With prosecco",
      tags: ["House"],
      version: item.version,
    };
    const saved = await patch(`/api/v1/menu/items/${item.id}`, edit, admin.cookie);
    expect(saved.status).toBe(200);
    expect(await dataOf(saved)).toMatchObject({
      name: "Negroni Sbagliato",
      description: "With prosecco",
      tags: ["House"],
      version: 1,
    });
    const stale = await patch(`/api/v1/menu/items/${item.id}`, edit, admin.cookie);
    expect((await errorOf(stale)).code).toBe("record_changed");

    const taken = await patch(
      `/api/v1/menu/items/${item.id}`,
      { ...edit, name: "Mojito", version: 1 },
      admin.cookie,
    );
    expect(taken.status).toBe(409);
    expect((await errorOf(taken)).code).toBe("conflict");
  });

  it("refuses a category that does not exist", async () => {
    const response = await post(
      "/api/v1/menu/items",
      {
        categoryId: "0194e8a0-0000-7000-8000-000000000000",
        name: "Orphan",
        station: "kitchen",
        price: 1000,
      },
      admin.cookie,
    );
    expect(response.status).toBe(422);
  });
});

describe("serves (3.2)", () => {
  it("Whisky with three serves: Single, Double and Bottle, in that order", async () => {
    const whisky = await addWhisky("Johnnie Walker Black");
    expect(whisky.serves.map(({ name, price }) => [name, price])).toEqual([
      ["Single", 25000],
      ["Double", 48000],
      ["Bottle", 520000],
    ]);
  });

  it("adds, renames and reorders serves", async () => {
    const whisky = await addWhisky("Jameson");
    const added = await post(
      `/api/v1/menu/items/${whisky.id}/serves`,
      { name: "Half bottle", price: 270000 },
      admin.cookie,
    );
    expect(added.status).toBe(201);
    const withHalf = await dataOf<MenuItemView>(added);
    expect(withHalf.serves.map(({ name }) => name)).toEqual([
      "Single",
      "Double",
      "Bottle",
      "Half bottle",
    ]);

    const single = withHalf.serves[0]!;
    const renamed = await patch(
      serveUrl(withHalf),
      { name: "Single 40 ml", price: single.price, version: single.version },
      admin.cookie,
    );
    expect(renamed.status).toBe(200);
    const [renameEntry] = await auditEntries("menu.serve-renamed", admin.id);
    expect(renameEntry).toMatchObject({
      before: { serve: "Single" },
      after: { serve: "Single 40 ml" },
    });

    const reversed = [...withHalf.serves].reverse().map(({ id }) => id);
    const reordered = await put(
      `/api/v1/menu/items/${whisky.id}/serves/order`,
      { ids: reversed },
      admin.cookie,
    );
    expect(reordered.status).toBe(200);
    expect((await dataOf<MenuItemView>(reordered)).serves.map(({ id }) => id)).toEqual(reversed);

    const duplicate = await post(
      `/api/v1/menu/items/${whisky.id}/serves`,
      { name: "Bottle", price: 1000 },
      admin.cookie,
    );
    expect(duplicate.status).toBe(409);
  });

  it("retires a serve, which stays listed for admin, but never the last live one", async () => {
    const whisky = await addWhisky("Glenfiddich");
    const [single, double, bottle] = whisky.serves;

    for (const serve of [single!, double!]) {
      const retired = await post(
        `/api/v1/menu/items/${whisky.id}/serves/${serve.id}/retire`,
        {},
        admin.cookie,
      );
      expect(retired.status).toBe(200);
    }
    const last = await post(
      `/api/v1/menu/items/${whisky.id}/serves/${bottle!.id}/retire`,
      {},
      admin.cookie,
    );
    expect(last.status).toBe(409);
    expect((await errorOf(last)).message).toBe(
      "An item needs at least one serve. Hide the item from the menu instead",
    );

    const listed = (await adminList()).find(({ id }) => id === whisky.id)!;
    expect(listed.serves.map(({ name, retiredAt }) => [name, retiredAt !== null])).toEqual([
      ["Single", true],
      ["Double", true],
      ["Bottle", false],
    ]);
    const again = await post(
      `/api/v1/menu/items/${whisky.id}/serves/${single!.id}/retire`,
      {},
      admin.cookie,
    );
    expect(again.status).toBe(409);
    expect(await auditEntries("menu.serve-retired", admin.id)).toHaveLength(2);
  });

  it("refuses two concurrent retires that would leave no live serve", async () => {
    const item = await addItem(admin.cookie, {
      categoryId: spirits.id,
      name: "Gordon's",
      station: "bar",
      serves: [
        { name: "Single", price: 20000 },
        { name: "Double", price: 38000 },
      ],
    });
    const responses = await Promise.all(
      item.serves.map(({ id }) =>
        post(`/api/v1/menu/items/${item.id}/serves/${id}/retire`, {}, admin.cookie),
      ),
    );
    expect(responses.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect(await db.menuServe.count({ where: { itemId: item.id, retiredAt: null } })).toBe(1);
  });
});

describe("price changes (3.3)", () => {
  it("writes menu.price-changed with the old and new price", async () => {
    const tibs = await addItem(admin.cookie, {
      categoryId: cocktails.id,
      name: "Tibs",
      station: "kitchen",
      price: 38000,
    });
    const serve = tibs.serves[0]!;
    const changed = await patch(
      serveUrl(tibs),
      { name: serve.name, price: 40000, version: serve.version },
      admin.cookie,
    );
    expect(changed.status).toBe(200);
    expect((await dataOf<MenuItemView>(changed)).serves[0]).toMatchObject({
      price: 40000,
      version: 1,
    });

    const entries = await auditEntries("menu.price-changed", admin.id);
    expect(entries.find(({ entityId }) => entityId === tibs.id)).toMatchObject({
      entityType: "menu-item",
      before: { serve: "Regular", price: 38000 },
      after: { serve: "Regular", price: 40000 },
    });
  });

  it("gives one of two concurrent edits 'This record was already handled'", async () => {
    const shiro = await addItem(admin.cookie, {
      categoryId: cocktails.id,
      name: "Shiro",
      station: "kitchen",
      price: 20000,
    });
    const serve = shiro.serves[0]!;
    const responses = await Promise.all(
      [21000, 22000].map((price) =>
        patch(serveUrl(shiro), { name: serve.name, price, version: serve.version }, admin.cookie),
      ),
    );
    expect(responses.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 409]);
    const loser = responses.find(({ status }) => status === 409)!;
    expect(await errorOf(loser)).toMatchObject({
      code: "record_changed",
      message: "This record was already handled",
    });
    const entries = await auditEntries("menu.price-changed", admin.id);
    expect(entries.filter(({ entityId }) => entityId === shiro.id)).toHaveLength(1);
  });
});

describe("ETB entry (3.4)", () => {
  const priceOf = async (typed: string) => {
    const price = parseEtb(typed);
    if (price === null) return null;
    const response = await post(
      "/api/v1/menu/items",
      { categoryId: spirits.id, name: `Typed ${typed}`, station: "bar", price },
      admin.cookie,
    );
    if (response.status !== 201) return response.status;
    const { id } = await dataOf<MenuItemView>(response);
    return (await db.menuServe.findFirstOrThrow({ where: { itemId: id } })).price;
  };

  it("stores 350 as 35000 santim, and 350.5 and 350.50 as 35050", async () => {
    expect(await priceOf("350")).toBe(35000);
    expect(await priceOf("350.5")).toBe(35050);
    expect(await priceOf("350.50")).toBe(35050);
  });

  it("refuses 0 at the contract and 350.555 before it is sent", async () => {
    expect(await priceOf("0")).toBe(422);
    expect(await priceOf("350.555")).toBeNull();
  });
});
