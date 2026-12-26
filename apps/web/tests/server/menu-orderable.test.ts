import type { MenuCategoryView, MenuItemView, OrderableMenu } from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { get, patch, post, signedInStaff } from "./helpers";
import { addCategory, addItem, dataOf, put } from "./menu-helpers";

/**
 * The orderable menu (FEATURE-0205, 5.1) through the mounted `/api` route:
 * categories in order and nested once, items with their live serves, sold
 * out marked and hidden items left out. It also checks the orderable half
 * of the reorder (2.3) and hide (4.2) scenarios.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "menu-orderable-boss@example.et");
const waiter = await signedInStaff("waiter", "menu-orderable-waiter@example.et");

const orderable = async (cookie = waiter.cookie) => {
  const response = await get("/api/v1/menu", cookie);
  expect(response.status).toBe(200);
  return dataOf<OrderableMenu>(response);
};
const topNames = async () => (await orderable()).categories.map(({ name }) => name);
const itemIn = async (categoryId: string, itemId: string) => {
  const { categories } = await orderable();
  const all = categories.flatMap((top) => [top, ...top.children]);
  return all.find(({ id }) => id === categoryId)?.items.find(({ id }) => id === itemId);
};

const mains = await addCategory(admin.cookie, "Mains");
const alcohol = await addCategory(admin.cookie, "Alcohol drinks");
const cocktails = await addCategory(admin.cookie, "Cocktails", alcohol.id);
const spirits = await addCategory(admin.cookie, "Spirits", alcohol.id);
const tibs = await addItem(admin.cookie, {
  categoryId: mains.id,
  name: "Tibs",
  station: "kitchen",
  price: 38000,
});
const mojito = await addItem(admin.cookie, {
  categoryId: cocktails.id,
  name: "Mojito",
  station: "bar",
  price: 35000,
});
const whisky = await addItem(admin.cookie, {
  categoryId: spirits.id,
  name: "Johnnie Walker Black",
  station: "bar",
  serves: [
    { name: "Single", price: 25000 },
    { name: "Double", price: 48000 },
    { name: "Bottle", price: 520000 },
  ],
});
// A category with nothing to order is left out.
await addCategory(admin.cookie, "Desserts");

describe("GET /api/v1/menu (5.1)", () => {
  it("gives a waiter categories in order, nested once, with live serves", async () => {
    expect(await orderable()).toEqual({
      categories: [
        {
          id: mains.id,
          name: "Mains",
          items: [
            {
              id: tibs.id,
              name: "Tibs",
              description: null,
              station: "kitchen",
              tags: [],
              soldOut: false,
              serves: [{ id: tibs.serves[0]!.id, name: "Regular", price: 38000 }],
            },
          ],
          children: [],
        },
        {
          id: alcohol.id,
          name: "Alcohol drinks",
          items: [],
          children: [
            {
              id: cocktails.id,
              name: "Cocktails",
              items: [expect.objectContaining({ id: mojito.id })],
            },
            {
              id: spirits.id,
              name: "Spirits",
              items: [
                expect.objectContaining({
                  id: whisky.id,
                  serves: whisky.serves.map(({ id, name, price }) => ({ id, name, price })),
                }),
              ],
            },
          ],
        },
      ],
    });
  });

  it("is open to every role that orders or prepares, and refuses housekeeping", async () => {
    for (const role of ["cashier", "bartender", "kitchen"]) {
      const staff = await signedInStaff(role, `menu-orderable-${role}@example.et`);
      expect((await get("/api/v1/menu", staff.cookie)).status).toBe(200);
    }
    const housekeeping = await signedInStaff("housekeeping", "menu-orderable-hk@example.et");
    expect((await get("/api/v1/menu", housekeeping.cookie)).status).toBe(403);
    expect((await get("/api/v1/menu", "")).status).toBe(401);
  });

  it("marks a sold-out item but keeps it listed", async () => {
    const kitfo = await addItem(admin.cookie, {
      categoryId: mains.id,
      name: "Kitfo",
      station: "kitchen",
      price: 45000,
    });
    await put(`/api/v1/menu/items/${kitfo.id}/sold-out`, { soldOut: true }, admin.cookie);
    expect(await itemIn(mains.id, kitfo.id)).toMatchObject({ soldOut: true });
  });

  it("leaves out retired serves", async () => {
    const gin = await addItem(admin.cookie, {
      categoryId: spirits.id,
      name: "Gordon's",
      station: "bar",
      serves: [
        { name: "Single", price: 20000 },
        { name: "Double", price: 38000 },
      ],
    });
    const single = gin.serves[0]!;
    await post(`/api/v1/menu/items/${gin.id}/serves/${single.id}/retire`, {}, admin.cookie);
    expect((await itemIn(spirits.id, gin.id))?.serves.map(({ name }) => name)).toEqual(["Double"]);
  });
});

describe("the orderable menu follows admin changes", () => {
  it("Reorder categories (2.3): Cocktails' group moves above Mains on every menu", async () => {
    expect(await topNames()).toEqual(["Mains", "Alcohol drinks"]);
    const groups = (
      await dataOf<MenuCategoryView[]>(await get("/api/v1/menu/categories", admin.cookie))
    ).filter(({ parentId }) => parentId === null);
    const order = [alcohol.id, ...groups.map(({ id }) => id).filter((id) => id !== alcohol.id)];
    expect((await put("/api/v1/menu/categories/order", { ids: order }, admin.cookie)).status).toBe(
      200,
    );
    expect(await topNames()).toEqual(["Alcohol drinks", "Mains"]);
  });

  it("Sub-category order follows a reorder inside the group", async () => {
    await put("/api/v1/menu/categories/order", { ids: [spirits.id, cocktails.id] }, admin.cookie);
    const { categories } = await orderable();
    const drinks = categories.find(({ id }) => id === alcohol.id)!;
    expect(drinks.children.map(({ name }) => name)).toEqual(["Spirits", "Cocktails"]);
  });

  it("Hide (4.2): a hidden item is missing here but still in the admin list", async () => {
    const special = await addItem(admin.cookie, {
      categoryId: mains.id,
      name: "Seasonal special",
      station: "kitchen",
      price: 50000,
    });
    expect(await itemIn(mains.id, special.id)).toBeDefined();
    await put(`/api/v1/menu/items/${special.id}/hide`, { hidden: true }, admin.cookie);
    expect(await itemIn(mains.id, special.id)).toBeUndefined();
    const adminList = await dataOf<MenuItemView[]>(await get("/api/v1/menu/items", admin.cookie));
    expect(adminList.find(({ id }) => id === special.id)?.hiddenAt).not.toBeNull();
  });

  it("A new price shows on the next read", async () => {
    const serve = tibs.serves[0]!;
    await patch(
      `/api/v1/menu/items/${tibs.id}/serves/${serve.id}`,
      { name: serve.name, price: 40000, version: serve.version },
      admin.cookie,
    );
    expect((await itemIn(mains.id, tibs.id))?.serves[0]?.price).toBe(40000);
  });
});
