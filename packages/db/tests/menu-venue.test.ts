import { newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, describe, expect, it } from "vitest";
import { createDb } from "../src";

/** The menu and floor constraints epic 2 relies on (FEATURE-0201, EPIC-02/D7 and D8). */
const db = createDb({ url: testDatabaseUrl(), poolMax: 2 });
afterAll(() => db.$disconnect());

const section = (name = `Section ${newId()}`) =>
  db.section.create({ data: { name, sortOrder: 0 } });

const table = (sectionId: string, label: string, seats = 4) =>
  db.diningTable.create({ data: { label, sectionId, seats, qrCode: newId() } });

describe("the menu", () => {
  it("refuses a serve priced at zero or below", async () => {
    const category = await db.menuCategory.create({
      data: { name: `Cocktails ${newId()}`, sortOrder: 0 },
    });
    const item = await db.menuItem.create({
      data: { categoryId: category.id, name: "Mojito", station: "bar" },
    });
    for (const price of [0, -100]) {
      await expect(
        db.menuServe.create({ data: { itemId: item.id, name: `Regular ${price}`, price } }),
      ).rejects.toThrow(/menu_serve_price_positive/);
    }
    await db.menuServe.create({ data: { itemId: item.id, name: "Regular", price: 35_000 } });
    expect(await db.menuServe.count({ where: { itemId: item.id } })).toBe(1);
  });
});

describe("tables", () => {
  it("refuses zero seats", async () => {
    const { id } = await section();
    await expect(table(id, `Z${newId()}`, 0)).rejects.toThrow(/dining_table_seats/);
  });

  it("refuses a second live table with the same label, in any case, and allows it once removed", async () => {
    const { id } = await section();
    const first = await table(id, "V1");
    await expect(table(id, "v1")).rejects.toMatchObject({ code: "P2002" });

    await db.diningTable.update({ where: { id: first.id }, data: { removedAt: new Date() } });
    await expect(table(id, "v1")).resolves.toMatchObject({ label: "v1" });
  });
});

describe("sections", () => {
  it("refuses a second live section with the same name, and lets a removed one's name be reused", async () => {
    const lounge = await section("Lounge");
    await expect(section("lounge")).rejects.toMatchObject({ code: "P2002" });

    await db.section.update({ where: { id: lounge.id }, data: { removedAt: new Date() } });
    const again = await section("Lounge");
    expect(again.id).not.toBe(lounge.id);
    expect(await db.section.count({ where: { name: "Lounge" } })).toBe(2);
  });
});
