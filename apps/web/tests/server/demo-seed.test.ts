import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { DEMO_SECTIONS, DEMO_TABLES, seedDemoData } from "../../scripts/demo-data";

/** `pnpm db:seed` (FEATURE-0209): the v2 demo menu, sections and 15 tables. */

async function counts() {
  return {
    categories: await db.menuCategory.count(),
    items: await db.menuItem.count(),
    serves: await db.menuServe.count(),
    sections: await db.section.count(),
    tables: await db.diningTable.count(),
  };
}

// The file shares one database: start each test from an empty menu and floor.
beforeEach(async () => {
  await db.diningTable.deleteMany();
  await db.section.deleteMany();
  await db.menuItem.deleteMany();
  await db.menuCategory.deleteMany({ where: { parentId: { not: null } } });
  await db.menuCategory.deleteMany();
});

describe("seedDemoData", () => {
  it("loads the v2 menu, 4 sections and 15 tables, and a second run adds nothing", async () => {
    const first = await seedDemoData(db);
    expect(first).toEqual({ categories: 14, items: 46, serves: 65, sections: 4, tables: 15 });
    expect(await counts()).toEqual(first);

    expect(await seedDemoData(db)).toEqual({
      categories: 0,
      items: 0,
      serves: 0,
      sections: 0,
      tables: 0,
    });
    expect(await counts()).toEqual(first);
  });

  it("nests sub-categories one level and gives every item a live serve and a station", async () => {
    await seedDemoData(db);

    const categories = await db.menuCategory.findMany({ include: { parent: true } });
    expect(categories.filter((category) => category.parent?.parentId)).toEqual([]);
    const spirits = categories.find((category) => category.name === "Spirits");
    expect(spirits?.parent?.name).toBe("Alcohol drinks");

    const items = await db.menuItem.findMany({
      include: { serves: { where: { retiredAt: null }, orderBy: { sortOrder: "asc" } } },
    });
    expect(items.filter((item) => item.serves.length === 0)).toEqual([]);
    expect(
      items.flatMap((item) => item.serves).every((serve) => Number.isInteger(serve.price)),
    ).toBe(true);

    const black = items.find((item) => item.name === "Johnnie Walker Black");
    expect(black).toMatchObject({ station: "bar" });
    expect(black?.serves.map(({ name, price }) => [name, price])).toEqual([
      ["Single", 45000],
      ["Double", 85000],
      ["Bottle", 950000],
    ]);
    const firfir = items.find((item) => item.name === "Firfir");
    expect(firfir).toMatchObject({ station: "kitchen", tags: ["Spicy"] });
    expect(firfir?.serves).toMatchObject([{ name: "Regular", price: 30000 }]);
  });

  it("puts each table in its section with a random QR code", async () => {
    await seedDemoData(db);

    const tables = await db.diningTable.findMany({ include: { section: true } });
    expect(tables.map((table) => [table.label, table.section.name]).sort()).toEqual(
      DEMO_TABLES.map((table) => [table.label, table.section]).sort(),
    );
    const codes = new Set(tables.map((table) => table.qrCode));
    expect(codes.size).toBe(15);
    for (const code of codes) expect(code).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(
      (await db.section.findMany({ orderBy: { sortOrder: "asc" } })).map(({ name }) => name),
    ).toEqual([...DEMO_SECTIONS]);
  });

  it("keeps rows an admin already made or changed, and adds only what is missing", async () => {
    const vip = await db.section.create({ data: { name: "vip", sortOrder: 9 } });
    const breakfast = await db.menuCategory.create({ data: { name: "Breakfast", sortOrder: 3 } });
    await db.menuItem.create({
      data: {
        categoryId: breakfast.id,
        name: "Firfir",
        station: "kitchen",
        serves: { create: { name: "Regular", price: 31000 } },
      },
    });

    const added = await seedDemoData(db);
    expect(added).toMatchObject({ categories: 13, items: 45, serves: 64, sections: 3 });

    const firfir = await db.menuItem.findFirstOrThrow({
      where: { name: "Firfir" },
      include: { serves: true },
    });
    expect(firfir.serves).toMatchObject([{ name: "Regular", price: 31000 }]);
    const v1 = await db.diningTable.findFirstOrThrow({ where: { label: "V1" } });
    expect(v1.sectionId).toBe(vip.id);
  });
});
