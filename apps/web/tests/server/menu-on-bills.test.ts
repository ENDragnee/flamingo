import type { BillView, MenuItemView } from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { patch, signedInStaff } from "./helpers";
import { addCategory, addItem } from "./menu-helpers";
import { approve, call, dataOf, openBill, openDay, sendRound } from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * The menu-catalog scenarios that end on a bill (FEATURE-0209, task 9.2):
 * they need EPIC-03's rounds, through the mounted `/api` route and against a
 * real database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "on-bills-boss@example.et");
const cashier = await signedInStaff("cashier", "on-bills-cashier@example.et");
const waiter = await signedInStaff("waiter", "on-bills-waiter@example.et");
await openDay(cashier.cookie);
const category = await addCategory(admin.cookie, "On bills");
const lounge = await addSection("Lounge", admin.cookie);

const billOn = async (label: string) =>
  openBill((await addTable(lounge.id, label, admin.cookie)).id, waiter.cookie);
const read = async (bill: BillView) =>
  dataOf<BillView>(await call("GET", `/api/v1/bills/${bill.id}`, waiter.cookie));
const serveOf = (item: MenuItemView, name: string) =>
  item.serves.find((serve) => serve.name === name)!;

describe("the menu on a bill", () => {
  it("Price changes while a bill is open: the approved round keeps 380 ETB, later rounds use 400 ETB", async () => {
    const tibs = await addItem(admin.cookie, {
      categoryId: category.id,
      name: "Tibs",
      station: "kitchen",
      price: 38_000,
    });
    const serve = serveOf(tibs, "Regular");
    const bill = await billOn("P1");
    const first = await sendRound(bill.id, [[serve.id, 1]], waiter.cookie);
    await approve(first, cashier.cookie);

    const repriced = await patch(
      `/api/v1/menu/items/${tibs.id}/serves/${serve.id}`,
      { name: serve.name, price: 40_000, version: serve.version },
      admin.cookie,
    );
    expect(repriced.status).toBe(200);
    const second = await sendRound(bill.id, [[serve.id, 1]], waiter.cookie);
    await approve(second, cashier.cookie);

    const { rounds, total } = await read(bill);
    const priceIn = (id: string) =>
      rounds.find((round) => round.id === id)?.items.map(({ unitPrice }) => unitPrice);
    expect(priceIn(first)).toEqual([38_000]);
    expect(priceIn(second)).toEqual([40_000]);
    expect(total).toBe(78_000);
  });

  it("Whisky with three serves: the round shows the chosen serve and its price", async () => {
    const whisky = await addItem(admin.cookie, {
      categoryId: category.id,
      name: "Johnnie Walker Black",
      station: "bar",
      serves: [
        { name: "Single", price: 25_000 },
        { name: "Double", price: 48_000 },
        { name: "Bottle", price: 520_000 },
      ],
    });
    const bill = await billOn("P2");
    const sent = await sendRound(bill.id, [[serveOf(whisky, "Double").id, 1]], waiter.cookie);

    const { rounds } = await read(bill);
    expect(rounds.find(({ id }) => id === sent)?.items).toMatchObject([
      { itemName: "Johnnie Walker Black", serveName: "Double", unitPrice: 48_000, quantity: 1 },
    ]);
  });
});
