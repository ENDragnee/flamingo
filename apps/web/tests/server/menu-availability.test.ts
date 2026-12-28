import type { MenuItemView } from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, get, signedInStaff } from "./helpers";
import { addCategory, addItem, dataOf, del, errorOf, put } from "./menu-helpers";

/**
 * Sold out, hide and delete (FEATURE-0204) through the mounted `/api`
 * route: sold out by station grant (4.1), hide and show (4.2) and delete
 * with the foreign-key mapping (4.3).
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "menu-avail-boss@example.et");
const kitchen = await signedInStaff("kitchen", "menu-avail-kitchen@example.et");
const bartender = await signedInStaff("bartender", "menu-avail-bar@example.et");
const cashier = await signedInStaff("cashier", "menu-avail-cashier@example.et");
const waiter = await signedInStaff("waiter", "menu-avail-waiter@example.et");
const mains = await addCategory(admin.cookie, "Availability mains");

const kitchenItem = (name: string) =>
  addItem(admin.cookie, { categoryId: mains.id, name, station: "kitchen", price: 45000 });
const barItem = (name: string) =>
  addItem(admin.cookie, { categoryId: mains.id, name, station: "bar", price: 15000 });
const soldOut = (item: MenuItemView, value: boolean, cookie: string) =>
  put(`/api/v1/menu/items/${item.id}/sold-out`, { soldOut: value }, cookie);
const stored = (item: MenuItemView) => db.menuItem.findUniqueOrThrow({ where: { id: item.id } });

describe("sold out and available (4.1)", () => {
  it("Kitchen runs out: kitchen staff mark Kitfo sold out", async () => {
    const kitfo = await kitchenItem("Kitfo");
    const response = await soldOut(kitfo, true, kitchen.cookie);
    expect(response.status).toBe(200);
    expect(await dataOf(response)).toMatchObject({ soldOutReason: "manual" });
    expect((await stored(kitfo)).soldOutReason).toBe("manual");

    const [entry] = await auditEntries("menu.sold-out", kitchen.id);
    expect(entry).toMatchObject({
      entityType: "menu-item",
      entityId: kitfo.id,
      before: { soldOut: false },
      after: { soldOut: true },
    });

    const back = await soldOut(kitfo, false, kitchen.cookie);
    expect(back.status).toBe(200);
    expect((await stored(kitfo)).soldOutReason).toBeNull();
    expect(await auditEntries("menu.available", kitchen.id)).toHaveLength(1);
  });

  it("Bartender and a kitchen item: refused, and Kitfo stays available", async () => {
    const kitfo = await kitchenItem("Kitfo special");
    const response = await soldOut(kitfo, true, bartender.cookie);
    expect(response.status).toBe(403);
    expect((await stored(kitfo)).soldOutReason).toBeNull();
    expect(await auditEntries("menu.sold-out", bartender.id)).toHaveLength(0);
  });

  it("lets a bartender mark bar items, and kitchen staff not", async () => {
    const beer = await barItem("St. George");
    expect((await soldOut(beer, true, kitchen.cookie)).status).toBe(403);
    expect((await soldOut(beer, true, bartender.cookie)).status).toBe(200);
  });

  it("lets cashier and admin mark any item", async () => {
    const tibs = await kitchenItem("Tibs");
    const wine = await barItem("Awash wine");
    expect((await soldOut(tibs, true, cashier.cookie)).status).toBe(200);
    expect((await soldOut(wine, true, cashier.cookie)).status).toBe(200);
    expect((await soldOut(tibs, false, admin.cookie)).status).toBe(200);
  });

  it("refuses a waiter before saying whether the item exists", async () => {
    const shiro = await kitchenItem("Shiro");
    expect((await soldOut(shiro, true, waiter.cookie)).status).toBe(403);
    const missing = await put(
      "/api/v1/menu/items/0194e8a0-0000-7000-8000-000000000000/sold-out",
      { soldOut: true },
      waiter.cookie,
    );
    expect(missing.status).toBe(403);
  });

  it("answers a repeat with record_changed", async () => {
    const firfir = await kitchenItem("Firfir");
    expect((await soldOut(firfir, true, kitchen.cookie)).status).toBe(200);
    const again = await soldOut(firfir, true, cashier.cookie);
    expect(again.status).toBe(409);
    expect((await errorOf(again)).code).toBe("record_changed");
  });

  it("never sets or clears the out_of_stock reason", async () => {
    const injera = await kitchenItem("Extra injera");
    await db.menuItem.update({ where: { id: injera.id }, data: { soldOutReason: "out_of_stock" } });
    for (const value of [false, true]) {
      const response = await soldOut(injera, value, admin.cookie);
      expect(response.status).toBe(409);
    }
    expect((await stored(injera)).soldOutReason).toBe("out_of_stock");
  });
});

describe("hide and show (4.2)", () => {
  it("hides an item, which stays in the admin list, and shows it again", async () => {
    const special = await kitchenItem("Seasonal special");
    const hidden = await put(
      `/api/v1/menu/items/${special.id}/hide`,
      { hidden: true },
      admin.cookie,
    );
    expect(hidden.status).toBe(200);
    expect((await dataOf<MenuItemView>(hidden)).hiddenAt).not.toBeNull();

    const list = await dataOf<MenuItemView[]>(await get("/api/v1/menu/items", admin.cookie));
    expect(list.find(({ id }) => id === special.id)?.hiddenAt).not.toBeNull();
    expect(await auditEntries("menu.item-hidden", admin.id)).toHaveLength(1);

    const again = await put(
      `/api/v1/menu/items/${special.id}/hide`,
      { hidden: true },
      admin.cookie,
    );
    expect(again.status).toBe(409);
    const shown = await put(
      `/api/v1/menu/items/${special.id}/hide`,
      { hidden: false },
      admin.cookie,
    );
    expect(shown.status).toBe(200);
    expect((await stored(special)).hiddenAt).toBeNull();
    expect(await auditEntries("menu.item-shown", admin.id)).toHaveLength(1);
  });

  it("is for admin only", async () => {
    const item = await kitchenItem("Hidden by cashier");
    const response = await put(
      `/api/v1/menu/items/${item.id}/hide`,
      { hidden: true },
      cashier.cookie,
    );
    expect(response.status).toBe(403);
  });
});

/** Puts `item` on a past bill: a business day, a tab bill, a round and one line. */
async function putOnABill(item: MenuItemView): Promise<void> {
  const day =
    (await db.businessDay.findFirst({ where: { status: "open" } })) ??
    (await db.businessDay.create({
      data: { id: newId(), businessDate: new Date(), openingFloat: 0, openedById: admin.id },
    }));
  const bill = await db.bill.create({
    data: {
      id: newId(),
      kind: "tab",
      tabName: "Walk-in",
      ownerId: admin.id,
      businessDayId: day.id,
    },
  });
  const round = await db.round.create({
    data: { id: newId(), billId: bill.id, seq: 1, createdById: admin.id },
  });
  const serve = item.serves[0]!;
  await db.roundItem.create({
    data: {
      id: newId(),
      roundId: round.id,
      menuItemId: item.id,
      serveId: serve.id,
      itemName: item.name,
      serveName: serve.name,
      station: item.station,
      unitPrice: serve.price,
      quantity: 1,
    },
  });
}

describe("delete (4.3)", () => {
  it("deletes an item never ordered, with its serves, audited", async () => {
    const item = await kitchenItem("Never ordered");
    const response = await del(`/api/v1/menu/items/${item.id}`, admin.cookie);
    expect(response.status).toBe(200);
    expect(await db.menuItem.count({ where: { id: item.id } })).toBe(0);
    expect(await db.menuServe.count({ where: { itemId: item.id } })).toBe(0);
    const [entry] = await auditEntries("menu.item-deleted", admin.id);
    expect(entry).toMatchObject({ entityId: item.id, before: { name: "Never ordered" } });
  });

  it("Delete an ordered item: refused, with the offer to hide it", async () => {
    const item = await kitchenItem("Ordered once");
    await putOnABill(item);
    const response = await del(`/api/v1/menu/items/${item.id}`, admin.cookie);
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toEqual({
      code: "conflict",
      message:
        "This item is on a past bill, so it cannot be deleted. Hide it from the menu instead",
      details: { offer: "hide" },
    });
    expect(await db.menuItem.count({ where: { id: item.id } })).toBe(1);
    expect(await auditEntries("menu.item-deleted", admin.id)).toHaveLength(1);

    const hidden = await put(`/api/v1/menu/items/${item.id}/hide`, { hidden: true }, admin.cookie);
    expect(hidden.status).toBe(200);
  });

  it("is for admin only, and answers a missing item with not_found", async () => {
    const item = await kitchenItem("Kept");
    expect((await del(`/api/v1/menu/items/${item.id}`, cashier.cookie)).status).toBe(403);
    expect((await del(`/api/v1/menu/items/${item.id}`, admin.cookie)).status).toBe(200);
    expect((await del(`/api/v1/menu/items/${item.id}`, admin.cookie)).status).toBe(404);
  });
});
