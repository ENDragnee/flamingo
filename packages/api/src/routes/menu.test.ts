import type { MenuCategoryView } from "@waldo/contracts";
import { err, fixedClock, ok } from "@waldo/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app";
import type { ApiDeps } from "../deps";
import { actor, guardFor, signedInAs } from "../testing";

const CATEGORY_ID = "0194e8a0-0000-7000-8000-000000000001";
const category: MenuCategoryView = {
  id: CATEGORY_ID,
  name: "Cocktails",
  parentId: null,
  sortOrder: 0,
  version: 0,
};
const calls: unknown[] = [];
beforeEach(() => {
  calls.length = 0;
});

const menu: NonNullable<ApiDeps["menu"]> = {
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
};
const { app } = createApp({
  clock: fixedClock("2026-12-26T08:00:00Z"),
  guard: guardFor(actor("a1", "admin", "*"), actor("w1", "waiter", [])),
  menu,
});

const send = (method: string, path: string, id: string, body?: unknown) =>
  app.request(path, {
    method,
    headers: { ...signedInAs(id), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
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
