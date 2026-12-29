import {
  publicMenuSchema,
  publicRoomTypeSchema,
  publicSectionSchema,
  publicTableSchema,
  type PublicMenu,
} from "@waldo/contracts";
import { revalidateTag } from "next/cache";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "@/env";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import {
  bookableRoomTypes,
  loungeSections,
  publicMenuRead,
  tableForCode,
} from "@/server/public-site";
import { patch, signedInStaff } from "./helpers";
import { addCategory, addItem, put } from "./menu-helpers";
import { addSection, addTable, del } from "./venue-helpers";

/**
 * The public reads (FEATURE-0805, tasks 5.1, 5.2 and 5.4; EPIC-08/D18 to
 * D20), through `apps/web/src/server/public-site.ts`, the reads the public
 * pages make. Each answer is parsed with its strict public schema, so a
 * staff-only field fails the test.
 *
 * Next's `use cache` is not active under Vitest, so each read goes to
 * `@waldo/core`, over the Redis menu when `TEST_REDIS_URL` is set; run the
 * file with and without it. What a menu write does to Next's own cache is
 * checked as the `menu` tag expired with `{ expire: 0 }`.
 */
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  revalidateTag: vi.fn(),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "public-reads-boss@example.et");
const kitchen = await signedInStaff("kitchen", "public-reads-kitchen@example.et");
const mains = await addCategory(admin.cookie, "Public mains");
const sides = await addCategory(admin.cookie, "Public sides", mains.id);

beforeEach(() => {
  vi.mocked(revalidateTag).mockClear();
});

const kitchenItem = (name: string, categoryId = mains.id) =>
  addItem(admin.cookie, { categoryId, name, station: "kitchen", price: 45000 });

/** Every item of the public menu, sub-categories included. */
const itemsOf = (menu: PublicMenu) =>
  menu.categories.flatMap((category) => [
    ...category.items,
    ...category.children.flatMap((child) => child.items),
  ]);
const listed = async (id: string) => itemsOf(await publicMenuRead()).find((item) => item.id === id);

describe("the public menu (5.1)", () => {
  it("parses with the strict schema, with no station and no serve id", async () => {
    await kitchenItem("Public tibs");
    await kitchenItem("Public salad", sides.id);
    const menu = await publicMenuRead();

    expect(publicMenuSchema.parse(menu)).toEqual(menu);
    expect(JSON.stringify(menu)).not.toContain("station");
    const mainsListed = menu.categories.find(({ id }) => id === mains.id);
    expect(mainsListed?.items.find(({ name }) => name === "Public tibs")).toEqual({
      id: expect.any(String),
      name: "Public tibs",
      description: null,
      tags: [],
      soldOut: false,
      serves: [{ name: "Regular", price: 45000 }],
    });
    expect(mainsListed?.children.map(({ name }) => name)).toEqual(["Public sides"]);
  });

  it("Hidden item: once admin hides it, the next read no longer lists it", async () => {
    const special = await kitchenItem("Public special");
    expect(await listed(special.id)).toBeDefined();

    const hidden = await put(
      `/api/v1/menu/items/${special.id}/hide`,
      { hidden: true },
      admin.cookie,
    );
    expect(hidden.status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledWith("menu", { expire: 0 });
    expect(await listed(special.id)).toBeUndefined();
  });

  it("lists a sold-out item, marked", async () => {
    const shiro = await kitchenItem("Public shiro");
    const response = await put(
      `/api/v1/menu/items/${shiro.id}/sold-out`,
      { soldOut: true },
      kitchen.cookie,
    );
    expect(response.status).toBe(200);
    expect(await listed(shiro.id)).toMatchObject({ name: "Public shiro", soldOut: true });
  });
});

describe(`the cached menu, Redis ${env.REDIS_ENABLED ? "on" : "off"} (5.4)`, () => {
  it("Item sold out: a read, a sold-out write, and the next read shows it sold out", async () => {
    const kitfo = await kitchenItem("Public kitfo");
    // The first read keeps the menu (in Redis when it is on).
    expect(await listed(kitfo.id)).toMatchObject({ soldOut: false });
    expect(await listed(kitfo.id)).toMatchObject({ soldOut: false });

    const response = await put(
      `/api/v1/menu/items/${kitfo.id}/sold-out`,
      { soldOut: true },
      kitchen.cookie,
    );
    expect(response.status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledWith("menu", { expire: 0 });
    expect(await listed(kitfo.id)).toMatchObject({ soldOut: true });

    await put(`/api/v1/menu/items/${kitfo.id}/sold-out`, { soldOut: false }, kitchen.cookie);
    expect(await listed(kitfo.id)).toMatchObject({ soldOut: false });
  });

  it("Price change: the next read shows the serve's new price", async () => {
    const beyaynetu = await kitchenItem("Public beyaynetu");
    expect((await listed(beyaynetu.id))?.serves).toEqual([{ name: "Regular", price: 45000 }]);

    const serve = beyaynetu.serves[0]!;
    const response = await patch(
      `/api/v1/menu/items/${beyaynetu.id}/serves/${serve.id}`,
      { name: serve.name, price: 52000, version: serve.version },
      admin.cookie,
    );
    expect(response.status).toBe(200);
    expect((await listed(beyaynetu.id))?.serves).toEqual([{ name: "Regular", price: 52000 }]);
  });

  it("a new item shows on the next read", async () => {
    await publicMenuRead();
    const firfir = await kitchenItem("Public firfir");
    expect(await listed(firfir.id)).toMatchObject({ name: "Public firfir" });
  });
});

const terrace = await addSection("Public terrace", admin.cookie);

describe("the table page's table (5.2)", () => {
  const codeOf = async (id: string) =>
    (await db.diningTable.findUniqueOrThrow({ where: { id }, select: { qrCode: true } })).qrCode;

  it("answers a live table's label for its current code, and nothing else", async () => {
    const table = await addTable(terrace.id, "P1", admin.cookie);
    const found = await tableForCode(await codeOf(table.id));
    expect(found).toEqual({ label: "P1" });
    expect(publicTableSchema.parse(found)).toEqual(found);
  });

  it("Removed table: a removed table's code and a code never issued both answer null", async () => {
    const table = await addTable(terrace.id, "P2", admin.cookie);
    const code = await codeOf(table.id);
    expect(await tableForCode(code)).toEqual({ label: "P2" });

    expect((await del(`/api/v1/venue/tables/${table.id}`, admin.cookie)).status).toBe(200);
    expect(await tableForCode(code)).toBeNull();
    expect(await tableForCode("bm90LWEtcmVhbC1jb2RlLXg")).toBeNull();
    expect(await tableForCode("")).toBeNull();
    expect(await tableForCode("x".repeat(500))).toBeNull();
  });

  it("a replaced code answers null and the new one the table", async () => {
    const table = await addTable(terrace.id, "P3", admin.cookie);
    const old = await codeOf(table.id);
    // FEATURE-0806 replaces codes through the API; here the row is changed directly.
    await db.diningTable.update({
      where: { id: table.id },
      data: { qrCode: "public-new-code-p3" },
    });
    expect(await tableForCode(old)).toBeNull();
    expect(await tableForCode("public-new-code-p3")).toEqual({ label: "P3" });
  });
});

describe("the lounge sections (5.2)", () => {
  it("lists live sections in floor order as { id, name }, removed sections left out", async () => {
    const garden = await addSection("Public garden", admin.cookie);
    const roof = await addSection("Public roof", admin.cookie);
    expect((await del(`/api/v1/venue/sections/${roof.id}`, admin.cookie)).status).toBe(200);

    const sections = await loungeSections();
    for (const section of sections) expect(publicSectionSchema.parse(section)).toEqual(section);
    const ids = sections.map(({ id }) => id);
    expect(sections).toContainEqual({ id: garden.id, name: "Public garden" });
    expect(ids).not.toContain(roof.id);

    const live = await db.section.findMany({
      where: { removedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true },
    });
    expect(ids).toEqual(live.map(({ id }) => id));
  });
});

describe("the bookable room types (5.2)", () => {
  it("lists a type with a live room, out of order included, and leaves out one with none", async () => {
    const deluxe = await db.roomType.create({
      data: { name: "Public deluxe", maxGuests: 3, nightlyRate: 240_000, description: "Balcony" },
    });
    const twin = await db.roomType.create({
      data: { name: "Public twin", maxGuests: 2, nightlyRate: 180_000 },
    });
    const empty = await db.roomType.create({
      data: { name: "Public empty", maxGuests: 2, nightlyRate: 100_000 },
    });
    const gone = await db.roomType.create({
      data: { name: "Public gone", maxGuests: 2, nightlyRate: 100_000 },
    });
    await db.room.create({ data: { number: "P101", floor: 1, roomTypeId: deluxe.id } });
    await db.room.create({
      data: {
        number: "P102",
        floor: 1,
        roomTypeId: twin.id,
        status: "out_of_order",
        outOfOrderNote: "Leak",
      },
    });
    await db.room.create({
      data: { number: "P103", floor: 1, roomTypeId: gone.id, removedAt: new Date() },
    });

    const types = await bookableRoomTypes();
    for (const type of types) expect(publicRoomTypeSchema.parse(type)).toEqual(type);
    expect(types).toEqual([
      {
        id: deluxe.id,
        name: "Public deluxe",
        maxGuests: 3,
        nightlyRate: 240_000,
        description: "Balcony",
      },
      { id: twin.id, name: "Public twin", maxGuests: 2, nightlyRate: 180_000, description: null },
    ]);
    expect(types.map(({ id }) => id)).not.toContain(empty.id);
    expect(types.map(({ id }) => id)).not.toContain(gone.id);
  });
});
