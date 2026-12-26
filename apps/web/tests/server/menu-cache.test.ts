import type { OrderableMenu } from "@waldo/contracts";
import { createDisabledRedis } from "@waldo/redis";
import { afterAll, describe, expect, it } from "vitest";
import { env } from "@/env";
import { audit } from "@/server/audit";
import { accessCache } from "@/server/auth";
import { db } from "@/server/db";
import { createMenuCache } from "@/server/menu-cache";
import { redis } from "@/server/redis";
import { get, signedInStaff } from "./helpers";
import { addCategory, addItem } from "./menu-helpers";

/**
 * The orderable menu kept in Redis (ARCH-006 §4). With Redis off
 * (`TEST_REDIS_URL` unset) every read loads the menu, as before; with it on,
 * a read is kept until a menu write clears it. `menu-orderable.test.ts`
 * checks that the API reads each write either way.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const cached = env.REDIS_ENABLED;
const menu = (name: string): OrderableMenu => ({
  categories: [{ id: name, name, items: [], children: [] }],
});

/** A load that counts its runs and answers `menu(answer)`. */
function loader(answer: () => string) {
  const load = async () => {
    load.runs += 1;
    return menu(answer());
  };
  load.runs = 0;
  return load;
}

describe("the menu cache", () => {
  const cache = createMenuCache(redis);

  it("keeps the menu until it is cleared", async () => {
    await cache.clear();
    const load = loader(() => "first");
    await cache.orderable(load);
    expect(await cache.orderable(load)).toEqual(menu("first"));
    expect(load.runs).toBe(cached ? 1 : 2);

    await cache.clear();
    await cache.orderable(load);
    expect(load.runs).toBe(cached ? 2 : 3);
  });

  it("never serves a menu that was read before a write committed", async () => {
    await cache.clear();
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    // The read loads the old menu, then the write commits and clears the
    // cache before the read keeps what it loaded.
    const slow = cache.orderable(async () => {
      await gate;
      return menu("old");
    });
    await cache.clear();
    release();
    expect(await slow).toEqual(menu("old"));

    const load = loader(() => "new");
    expect(await cache.orderable(load)).toEqual(menu("new"));
    expect(load.runs).toBe(1);
  });

  it("loads every time with Redis off", async () => {
    const off = createMenuCache(() =>
      createDisabledRedis({ keyPrefix: "flamingo-test", environment: "test" }),
    );
    const load = loader(() => "fresh");
    await off.orderable(load);
    await off.clear();
    await off.orderable(load);
    await off.orderable(load);
    expect(load.runs).toBe(3);
  });

  it("is cleared through Ctx.cache", async () => {
    await cache.clear();
    const load = loader(() => "kept");
    await cache.orderable(load);
    await accessCache.invalidation.invalidate({ kind: "menu" });
    await cache.orderable(load);
    expect(load.runs).toBe(2);
  });
});

describe("GET /api/v1/menu", () => {
  it("still checks the caller's access when the menu is kept", async () => {
    const admin = await signedInStaff("admin", "menu-cache-boss@example.et");
    const waiter = await signedInStaff("waiter", "menu-cache-waiter@example.et");
    const housekeeper = await signedInStaff("housekeeping", "menu-cache-rooms@example.et");
    const drinks = await addCategory(admin.cookie, "Cache drinks");
    await addItem(admin.cookie, {
      categoryId: drinks.id,
      name: "Macchiato",
      station: "bar",
      price: 4000,
    });

    expect((await get("/api/v1/menu", waiter.cookie)).status).toBe(200);
    expect((await get("/api/v1/menu", housekeeper.cookie)).status).toBe(403);
  });
});
