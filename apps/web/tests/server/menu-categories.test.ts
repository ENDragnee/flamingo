import type { MenuCategoryView } from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, get, patch, post, signedInStaff } from "./helpers";
import { addCategory, dataOf, errorOf, put } from "./menu-helpers";

/**
 * Menu categories (FEATURE-0202) through the mounted `/api` route: add and
 * rename with a unique name and the version check (2.1), one level of
 * nesting (2.2) and reordering a sibling group (2.3).
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "menu-categories-boss@example.et");

const names = async () =>
  (await dataOf<MenuCategoryView[]>(await get("/api/v1/menu/categories", admin.cookie))).map(
    ({ name }) => name,
  );

describe("add and rename (2.1)", () => {
  it("adds a category at the end of the top level, audited", async () => {
    const created = await addCategory(admin.cookie, "Hot drinks");
    expect(created).toMatchObject({ name: "Hot drinks", parentId: null, version: 0 });
    expect((await names()).at(-1)).toBe("Hot drinks");
    const [entry] = await auditEntries("menu.category-created", admin.id);
    expect(entry).toMatchObject({
      entityType: "menu-category",
      entityId: created.id,
      after: { name: "Hot drinks", parentId: null },
    });
  });

  it("refuses a name another category has, in any case", async () => {
    await addCategory(admin.cookie, "Soft drinks");
    const again = await post("/api/v1/menu/categories", { name: "soft DRINKS" }, admin.cookie);
    expect(again.status).toBe(409);
    expect(await errorOf(again)).toMatchObject({
      code: "conflict",
      details: {
        fields: [{ field: "name", messages: ["A category with this name already exists"] }],
      },
    });
  });

  it("renames with the version check", async () => {
    const created = await addCategory(admin.cookie, "Juices");
    const renamed = await patch(
      `/api/v1/menu/categories/${created.id}`,
      { name: "Fresh juices", parentId: null, version: created.version },
      admin.cookie,
    );
    expect(renamed.status).toBe(200);
    expect(await dataOf(renamed)).toMatchObject({ name: "Fresh juices", version: 1 });

    const stale = await patch(
      `/api/v1/menu/categories/${created.id}`,
      { name: "Juice bar", parentId: null, version: created.version },
      admin.cookie,
    );
    expect(stale.status).toBe(409);
    expect(await errorOf(stale)).toMatchObject({
      code: "record_changed",
      message: "This record was already handled",
    });
  });

  it("refuses renaming onto a taken name", async () => {
    await addCategory(admin.cookie, "Beers");
    const wines = await addCategory(admin.cookie, "Wines");
    const response = await patch(
      `/api/v1/menu/categories/${wines.id}`,
      { name: "BEERS", parentId: null, version: wines.version },
      admin.cookie,
    );
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe("conflict");
  });

  it("is for admin only", async () => {
    const waiter = await signedInStaff("waiter", "menu-categories-waiter@example.et");
    const response = await post("/api/v1/menu/categories", { name: "Nope" }, waiter.cookie);
    expect(response.status).toBe(403);
    expect((await get("/api/v1/menu/categories", waiter.cookie)).status).toBe(403);
  });
});

describe("one level of nesting (2.2)", () => {
  it("Sub-category: Cocktails and Spirits inside Alcohol drinks", async () => {
    const alcohol = await addCategory(admin.cookie, "Alcohol drinks");
    const cocktails = await addCategory(admin.cookie, "Cocktails");
    const spirits = await addCategory(admin.cookie, "Spirits", alcohol.id);
    const moved = await patch(
      `/api/v1/menu/categories/${cocktails.id}`,
      { name: "Cocktails", parentId: alcohol.id, version: cocktails.version },
      admin.cookie,
    );
    expect(moved.status).toBe(200);

    const list = await dataOf<MenuCategoryView[]>(
      await get("/api/v1/menu/categories", admin.cookie),
    );
    const at = list.findIndex(({ id }) => id === alcohol.id);
    expect(list.slice(at, at + 3).map(({ name, parentId }) => [name, parentId])).toEqual([
      ["Alcohol drinks", null],
      ["Spirits", alcohol.id],
      ["Cocktails", alcohol.id],
    ]);
    expect(spirits.parentId).toBe(alcohol.id);
  });

  it("Too deep: nothing goes inside a sub-category", async () => {
    const top = await addCategory(admin.cookie, "Drinks menu");
    const inner = await addCategory(admin.cookie, "Aperitifs", top.id);
    const tooDeep = await post(
      "/api/v1/menu/categories",
      { name: "Vermouth", parentId: inner.id },
      admin.cookie,
    );
    expect(tooDeep.status).toBe(422);
    expect(await errorOf(tooDeep)).toMatchObject({
      code: "validation",
      details: { fields: [{ field: "parentId" }] },
    });

    const other = await addCategory(admin.cookie, "Digestifs");
    const moveIn = await patch(
      `/api/v1/menu/categories/${other.id}`,
      { name: "Digestifs", parentId: inner.id, version: other.version },
      admin.cookie,
    );
    expect(moveIn.status).toBe(422);
    expect(await db.menuCategory.findUnique({ where: { id: other.id } })).toMatchObject({
      parentId: null,
    });
  });

  it("keeps a category that holds others at the top level", async () => {
    const holder = await addCategory(admin.cookie, "Food");
    await addCategory(admin.cookie, "Mains", holder.id);
    const target = await addCategory(admin.cookie, "Kitchen menu");
    const response = await patch(
      `/api/v1/menu/categories/${holder.id}`,
      { name: "Food", parentId: target.id, version: holder.version },
      admin.cookie,
    );
    expect(response.status).toBe(422);
  });

  it("refuses a parent that does not exist, and the category itself", async () => {
    const lone = await addCategory(admin.cookie, "Snacks");
    const missing = await post(
      "/api/v1/menu/categories",
      { name: "Chips", parentId: "0194e8a0-0000-7000-8000-000000000000" },
      admin.cookie,
    );
    expect(missing.status).toBe(422);
    const self = await patch(
      `/api/v1/menu/categories/${lone.id}`,
      { name: "Snacks", parentId: lone.id, version: lone.version },
      admin.cookie,
    );
    expect(self.status).toBe(422);
  });
});

describe("reorder a sibling group (2.3)", () => {
  it("Reorder categories: Cocktails moves above Mains", async () => {
    const mains = await addCategory(admin.cookie, "Grills");
    const cocktails = await addCategory(admin.cookie, "Mixed drinks");
    const before = await names();
    expect(before.indexOf("Grills")).toBeLessThan(before.indexOf("Mixed drinks"));

    const topLevel = (
      await dataOf<MenuCategoryView[]>(await get("/api/v1/menu/categories", admin.cookie))
    )
      .filter(({ parentId }) => parentId === null)
      .map(({ id }) => id);
    const order = [
      cocktails.id,
      mains.id,
      ...topLevel.filter((id) => id !== cocktails.id && id !== mains.id),
    ];
    const response = await put("/api/v1/menu/categories/order", { ids: order }, admin.cookie);
    expect(response.status).toBe(200);
    const after = await dataOf<MenuCategoryView[]>(response);
    expect(after.filter(({ parentId }) => parentId === null).map(({ id }) => id)).toEqual(order);
    expect(await names()).toEqual(after.map(({ name }) => name));

    const [entry] = await auditEntries("menu.categories-reordered", admin.id);
    expect(entry).toMatchObject({ entityType: "menu-category", after: { order } });
  });

  it("reorders the sub-categories of one parent", async () => {
    const parent = await addCategory(admin.cookie, "Coffee");
    const a = await addCategory(admin.cookie, "Espresso", parent.id);
    const b = await addCategory(admin.cookie, "Macchiato", parent.id);
    const response = await put(
      "/api/v1/menu/categories/order",
      { ids: [b.id, a.id] },
      admin.cookie,
    );
    expect(response.status).toBe(200);
    const list = await dataOf<MenuCategoryView[]>(response);
    expect(list.filter(({ parentId }) => parentId === parent.id).map(({ id }) => id)).toEqual([
      b.id,
      a.id,
    ]);
  });

  it("refuses part of a group, or ids from two groups", async () => {
    const parent = await addCategory(admin.cookie, "Tea");
    const a = await addCategory(admin.cookie, "Green tea", parent.id);
    await addCategory(admin.cookie, "Black tea", parent.id);
    const part = await put("/api/v1/menu/categories/order", { ids: [a.id] }, admin.cookie);
    expect(part.status).toBe(422);
    const mixed = await put(
      "/api/v1/menu/categories/order",
      { ids: [a.id, parent.id] },
      admin.cookie,
    );
    expect(mixed.status).toBe(422);
  });
});
