import type { MenuCategoryView, MenuItemView } from "@waldo/contracts";
import { err, fixedClock, ok } from "@waldo/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../app";
import type { ApiModules } from "../../../deps";
import { actor, guardFor, signedInAs } from "../../../testing";

const CATEGORY_ID = "0194e8a0-0000-7000-8000-000000000001";
const category: MenuCategoryView = {
  id: CATEGORY_ID,
  name: "Cocktails",
  parentId: null,
  sortOrder: 0,
  version: 0,
};
const ITEM_ID = "0194e8a0-0000-7000-8000-000000000002";
const SERVE_ID = "0194e8a0-0000-7000-8000-000000000003";
const item: MenuItemView = {
  id: ITEM_ID,
  categoryId: CATEGORY_ID,
  name: "Mojito",
  description: null,
  station: "bar",
  tags: [],
  sortOrder: 0,
  soldOutReason: null,
  hiddenAt: null,
  serves: [
    { id: SERVE_ID, name: "Regular", price: 35000, sortOrder: 0, retiredAt: null, version: 0 },
  ],
  version: 0,
};
const calls: unknown[] = [];
beforeEach(() => {
  calls.length = 0;
});

const menu: NonNullable<ApiModules["menu"]> = {
  listOrderable: async () => ({ categories: [] }),
  listCategories: async () => [category],
  createCategory: async (by, input) => {
    calls.push(["createCategory", by.id, input]);
    return input.name === "Taken"
      ? err({ code: "conflict", message: "A category with this name already exists" })
      : ok({ ...category, name: input.name, parentId: input.parentId });
  },
  updateCategory: async (_by, id, input) =>
    input.version === 9
      ? err({ code: "record_changed", message: "This record was already handled" })
      : ok({ ...category, id, name: input.name }),
  reorderCategories: async (_by, input) => {
    calls.push(["reorderCategories", input]);
    return ok([category]);
  },
  listItems: async () => [item],
  createItem: async (_by, input) => {
    calls.push(["createItem", input]);
    return ok(item);
  },
  updateItem: async (_by, id) => ok({ ...item, id }),
  addServe: async (_by, itemId, input) => {
    calls.push(["addServe", itemId, input]);
    return ok(item);
  },
  updateServe: async (_by, itemId, serveId, input) => {
    calls.push(["updateServe", itemId, serveId, input]);
    return ok(item);
  },
  reorderServes: async () => ok(item),
  retireServe: async () =>
    err({
      code: "conflict",
      message: "An item needs at least one serve. Hide the item from the menu instead",
    }),
  setSoldOut: async (by, id, input) => {
    calls.push(["setSoldOut", by.id, id, input]);
    return ok({ ...item, soldOutReason: input.soldOut ? "manual" : null });
  },
  setHidden: async (_by, id) => ok({ ...item, id, hiddenAt: "2026-12-26T08:00:00.000Z" }),
  deleteItem: async () =>
    err({
      code: "conflict",
      message:
        "This item is on a past bill, so it cannot be deleted. Hide it from the menu instead",
      details: { offer: "hide" },
    }),
};
const { app } = createApp({
  clock: fixedClock("2026-12-26T08:00:00Z"),
  guard: guardFor(
    actor("a1", "admin", "*"),
    actor("w1", "waiter", []),
    actor("b1", "bartender", [{ permission: "menu.item.mark-sold-out", scope: "bar" }]),
  ),
  modules: { menu },
});

const send = (method: string, path: string, id: string, body?: unknown) =>
  app.request(path, {
    method,
    headers: { ...signedInAs(id), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

describe("orderable menu route", () => {
  it("serves a role with menu.item.view and refuses one without", async () => {
    const { app: withView } = createApp({
      clock: fixedClock("2026-12-26T08:00:00Z"),
      guard: guardFor(
        actor("w2", "waiter", [{ permission: "menu.item.view" }]),
        actor("h1", "housekeeping", [{ permission: "inn.room.clean" }]),
      ),
      modules: { menu },
    });
    const as = (id: string) => withView.request("/api/v1/menu", { headers: signedInAs(id) });
    expect((await as("w2")).status).toBe(200);
    expect((await as("h1")).status).toBe(403);
  });
});

describe("menu category routes", () => {
  it("lists for admin and refuses a waiter", async () => {
    const res = await send("GET", "/api/v1/menu/categories", "a1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: [category] });
    expect((await send("GET", "/api/v1/menu/categories", "w1")).status).toBe(403);
  });

  it("creates at the top level by default", async () => {
    const res = await send("POST", "/api/v1/menu/categories", "a1", { name: "Mains" });
    expect(res.status).toBe(201);
    expect(calls).toEqual([["createCategory", "a1", { name: "Mains", parentId: null }]]);
  });

  it("answers a taken name with 409 conflict", async () => {
    const res = await send("POST", "/api/v1/menu/categories", "a1", { name: "Taken" });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("conflict");
  });

  it("refuses an empty name before the use case", async () => {
    const res = await send("POST", "/api/v1/menu/categories", "a1", { name: " " });
    expect(res.status).toBe(422);
    expect(calls).toEqual([]);
  });

  it("answers a stale version with 409 record_changed", async () => {
    const res = await send("PATCH", `/api/v1/menu/categories/${CATEGORY_ID}`, "a1", {
      name: "Cocktails",
      parentId: null,
      version: 9,
    });
    expect(res.status).toBe(409);
  });

  it("reorders with each id once", async () => {
    const once = await send("PUT", "/api/v1/menu/categories/order", "a1", { ids: [CATEGORY_ID] });
    expect(once.status).toBe(200);
    const twice = await send("PUT", "/api/v1/menu/categories/order", "a1", {
      ids: [CATEGORY_ID, CATEGORY_ID],
    });
    expect(twice.status).toBe(422);
    expect(calls).toEqual([["reorderCategories", { ids: [CATEGORY_ID] }]]);
  });
});

const errorOf = async (res: Response) =>
  ((await res.json()) as { error: { code: string; details?: { fields?: { field: string }[] } } })
    .error;

describe("menu item and serve routes", () => {
  const mojito = { categoryId: CATEGORY_ID, name: "Mojito", station: "bar" };

  it("creates an item from one price", async () => {
    const res = await send("POST", "/api/v1/menu/items", "a1", { ...mojito, price: 35000 });
    expect(res.status).toBe(201);
    expect(calls).toEqual([["createItem", { ...mojito, tags: [], price: 35000 }]]);
  });

  it("Missing station: flags the station field and calls nothing", async () => {
    const { station: _station, ...noStation } = mojito;
    const res = await send("POST", "/api/v1/menu/items", "a1", { ...noStation, price: 35000 });
    expect(res.status).toBe(422);
    const fields = (await errorOf(res)).details?.fields?.map(({ field }) => field);
    expect(fields).toEqual(["station"]);
    expect(calls).toEqual([]);
  });

  it("refuses zero, negative and sub-santim prices, at the contract", async () => {
    for (const price of [0, -100, 35050.5]) {
      const res = await send("POST", "/api/v1/menu/items", "a1", { ...mojito, price });
      expect(res.status).toBe(422);
      const serve = await send("PATCH", `/api/v1/menu/items/${ITEM_ID}/serves/${SERVE_ID}`, "a1", {
        name: "Regular",
        price,
        version: 0,
      });
      expect(serve.status).toBe(422);
    }
    expect(calls).toEqual([]);
  });

  it("refuses a price and serves together, and no price at all", async () => {
    const both = await send("POST", "/api/v1/menu/items", "a1", {
      ...mojito,
      price: 35000,
      serves: [{ name: "Single", price: 25000 }],
    });
    const none = await send("POST", "/api/v1/menu/items", "a1", mojito);
    expect([both.status, none.status]).toEqual([422, 422]);
  });

  it("changes a serve's price", async () => {
    const res = await send("PATCH", `/api/v1/menu/items/${ITEM_ID}/serves/${SERVE_ID}`, "a1", {
      name: "Regular",
      price: 40000,
      version: 0,
    });
    expect(res.status).toBe(200);
    expect(calls).toEqual([
      ["updateServe", ITEM_ID, SERVE_ID, { name: "Regular", price: 40000, version: 0 }],
    ]);
  });

  it("answers a refused retire with 409 conflict", async () => {
    const res = await send("POST", `/api/v1/menu/items/${ITEM_ID}/serves/${SERVE_ID}/retire`, "a1");
    expect(res.status).toBe(409);
  });

  it("is for admin only", async () => {
    expect((await send("GET", "/api/v1/menu/items", "w1")).status).toBe(403);
    const res = await send("POST", `/api/v1/menu/items/${ITEM_ID}/serves`, "w1", {
      name: "Double",
      price: 48000,
    });
    expect(res.status).toBe(403);
  });
});

describe("sold out, hide and delete routes", () => {
  it("lets any signed-in caller reach sold out; the use case checks the station", async () => {
    const res = await send("PUT", `/api/v1/menu/items/${ITEM_ID}/sold-out`, "b1", {
      soldOut: true,
    });
    expect(res.status).toBe(200);
    expect(calls).toEqual([["setSoldOut", "b1", ITEM_ID, { soldOut: true }]]);
  });

  it("keeps hide for admin", async () => {
    const body = { hidden: true };
    expect((await send("PUT", `/api/v1/menu/items/${ITEM_ID}/hide`, "b1", body)).status).toBe(403);
    expect((await send("PUT", `/api/v1/menu/items/${ITEM_ID}/hide`, "a1", body)).status).toBe(200);
  });

  it("answers a delete of an ordered item with the hide offer", async () => {
    const res = await send("DELETE", `/api/v1/menu/items/${ITEM_ID}`, "a1");
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: unknown }).error).toEqual({
      code: "conflict",
      message:
        "This item is on a past bill, so it cannot be deleted. Hide it from the menu instead",
      details: { offer: "hide" },
    });
  });
});
