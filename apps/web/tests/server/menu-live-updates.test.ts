import type { OrderableMenu, RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import { revalidateTag } from "next/cache";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { accessCache } from "@/server/auth";
import { appCache } from "@/server/cache";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { get, patch, post, signedInStaff } from "./helpers";
import { addCategory, addItem, dataOf, del, put } from "./menu-helpers";

/**
 * Live menu updates (FEATURE-0205, 5.2) through the mounted `/api` route,
 * with `REALTIME_DRIVER=memory`: every menu write signals `menu.changed` on
 * the floor, cashier, bar and kitchen topics after it commits, and expires
 * the public menu's cache tag once the Redis menu is cleared (EPIC-08/D18). The two-browser check (a sold-out item
 * shows on another screen within 3 seconds) is Playwright's, with the
 * screens of FEATURE-0205 5.3 and FEATURE-0208.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const memory = realtime.memory!;
const admin = await signedInStaff("admin", "menu-live-boss@example.et");
const kitchen = await signedInStaff("kitchen", "menu-live-kitchen@example.et");
const bartender = await signedInStaff("bartender", "menu-live-bar@example.et");
const waiter = await signedInStaff("waiter", "menu-live-waiter@example.et");
const mains = await addCategory(admin.cookie, "Live mains");

const TOPICS = ["floor", "cashier", "bar", "kitchen"] as const;
/** What open menus listening on the menu's topics hear. */
const heard: [RealtimeTopic, RealtimeEvent][] = [];
memory.subscribe([...TOPICS], (topic, event) => heard.push([topic, event]));
beforeEach(() => {
  heard.length = 0;
  vi.mocked(revalidateTag).mockClear();
});

const changed = (id: string) =>
  TOPICS.map((topic) => [topic, { type: "menu.changed", id }] as [RealtimeTopic, RealtimeEvent]);
const kitchenItem = (name: string) =>
  addItem(admin.cookie, { categoryId: mains.id, name, station: "kitchen", price: 45000 });

describe("a sold-out item reaches other screens", () => {
  it("Kitchen runs out: a waiter's open menu hears it within 3 seconds and sees Kitfo sold out", async () => {
    const kitfo = await kitchenItem("Live kitfo");
    heard.length = 0;
    const waiterHeard: RealtimeEvent[] = [];
    const stop = memory.subscribe(["floor"], (_topic, event) => waiterHeard.push(event));

    const started = Date.now();
    const response = await put(
      `/api/v1/menu/items/${kitfo.id}/sold-out`,
      { soldOut: true },
      kitchen.cookie,
    );
    expect(response.status).toBe(200);
    await vi.waitFor(() => expect(waiterHeard).toEqual([{ type: "menu.changed", id: kitfo.id }]), {
      timeout: 3000,
    });
    stop();

    // The waiter's screen refetches on the signal.
    const menu = await dataOf<OrderableMenu>(await get("/api/v1/menu", waiter.cookie));
    const listed = menu.categories
      .find(({ id }) => id === mains.id)
      ?.items.find(({ id }) => id === kitfo.id);
    expect(listed).toMatchObject({ soldOut: true });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(heard).toEqual(changed(kitfo.id));
  });
});

describe("every menu write signals menu.changed after commit", () => {
  it("on category add, rename and reorder", async () => {
    const response = await post("/api/v1/menu/categories", { name: "Live drinks" }, admin.cookie);
    const created = await dataOf<{ id: string; version: number }>(response);
    expect(heard).toEqual(changed(created.id));

    heard.length = 0;
    await patch(
      `/api/v1/menu/categories/${created.id}`,
      { name: "Live drinks bar", parentId: null, version: created.version },
      admin.cookie,
    );
    expect(heard).toEqual(changed(created.id));

    heard.length = 0;
    const inner = await addCategory(admin.cookie, "Live juices", created.id);
    heard.length = 0;
    await put("/api/v1/menu/categories/order", { ids: [inner.id] }, admin.cookie);
    expect(heard).toEqual(changed(created.id));
  });

  it("on item add and edit, serve changes, hide and delete", async () => {
    const item = await kitchenItem("Live shiro");
    expect(heard).toEqual(changed(item.id));
    const serve = item.serves[0]!;
    const writes = [
      () =>
        patch(
          `/api/v1/menu/items/${item.id}`,
          {
            categoryId: mains.id,
            name: "Live shiro",
            station: "kitchen",
            description: null,
            tags: [],
            version: 0,
          },
          admin.cookie,
        ),
      () =>
        post(`/api/v1/menu/items/${item.id}/serves`, { name: "Large", price: 60000 }, admin.cookie),
      () =>
        patch(
          `/api/v1/menu/items/${item.id}/serves/${serve.id}`,
          { name: serve.name, price: 47000, version: serve.version },
          admin.cookie,
        ),
      () => post(`/api/v1/menu/items/${item.id}/serves/${serve.id}/retire`, {}, admin.cookie),
      () => put(`/api/v1/menu/items/${item.id}/hide`, { hidden: true }, admin.cookie),
      () => del(`/api/v1/menu/items/${item.id}`, admin.cookie),
    ];
    for (const write of writes) {
      heard.length = 0;
      expect((await write()).status).toBeLessThan(300);
      expect(heard).toEqual(changed(item.id));
    }
  });

  it("expires the public menu's cache tag at once, once per write", async () => {
    const item = await kitchenItem("Live firfir");
    expect(vi.mocked(revalidateTag).mock.calls).toEqual([["menu", { expire: 0 }]]);
    vi.mocked(revalidateTag).mockClear();
    await put(`/api/v1/menu/items/${item.id}/sold-out`, { soldOut: true }, admin.cookie);
    expect(vi.mocked(revalidateTag).mock.calls).toEqual([["menu", { expire: 0 }]]);
  });

  it("bumps the Redis menu's generation before it expires the tag", async () => {
    const order: string[] = [];
    const clear = accessCache.invalidation.invalidate.bind(accessCache.invalidation);
    const spy = vi
      .spyOn(accessCache.invalidation, "invalidate")
      .mockImplementation(async (...data) => {
        await clear(...data);
        if (data.some((item) => item.kind === "menu")) order.push("generation");
      });
    vi.mocked(revalidateTag).mockImplementation((tag) => void order.push(`tag:${tag}`));
    try {
      const item = await kitchenItem("Live shiro");
      order.length = 0;
      await put(`/api/v1/menu/items/${item.id}/sold-out`, { soldOut: true }, admin.cookie);
      expect(order).toEqual(["generation", "tag:menu"]);
    } finally {
      spy.mockRestore();
      vi.mocked(revalidateTag).mockReset();
    }
  });

  it("expires the site's tag, which only Next caches, for a site write", async () => {
    const spy = vi.spyOn(accessCache.invalidation, "invalidate");
    try {
      await appCache.invalidate({ kind: "site" });
      expect(vi.mocked(revalidateTag).mock.calls).toEqual([["site", { expire: 0 }]]);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("sends nothing for a refused or conflicting write, which changed nothing", async () => {
    const item = await kitchenItem("Live tibs");
    heard.length = 0;
    vi.mocked(revalidateTag).mockClear();

    const bartenderRefused = await put(
      `/api/v1/menu/items/${item.id}/sold-out`,
      { soldOut: true },
      bartender.cookie,
    );
    const stale = await patch(
      `/api/v1/menu/items/${item.id}`,
      {
        categoryId: mains.id,
        name: "Stale",
        station: "kitchen",
        description: null,
        tags: [],
        version: 7,
      },
      admin.cookie,
    );
    const lastServe = await post(
      `/api/v1/menu/items/${item.id}/serves/${item.serves[0]!.id}/retire`,
      {},
      admin.cookie,
    );
    expect([bartenderRefused.status, stale.status, lastServe.status]).toEqual([403, 409, 409]);
    expect(heard).toEqual([]);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("is not heard on the staff or housekeeping topics", async () => {
    const elsewhere: unknown[] = [];
    const stop = memory.subscribe(["staff", "housekeeping", "frontdesk"], (...signal) =>
      elsewhere.push(signal),
    );
    await kitchenItem("Live injera");
    stop();
    expect(elsewhere).toEqual([]);
  });
});
