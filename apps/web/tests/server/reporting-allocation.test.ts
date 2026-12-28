import { allocate, revenueLineShares } from "@waldo/core/reporting";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { createStaff } from "./helpers";
import {
  at,
  bill,
  closeDayAt,
  menuItem,
  openDayOn,
  type Item,
  type LineSpec,
} from "./reporting-revenue-helpers";

/**
 * The station split in SQL equals `allocate` (FEATURE-0703 task 3.1;
 * EPIC-07/D5) on 200 generated bills: lines of both stations, quantities,
 * line discounts and comps, bill discounts, bills paid in several parts,
 * and bills whose every line is comped.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const DATE = "2024-11-20";
const BILLS = 200;

/** A small seeded generator, so a failure can be run again. */
function generator(seed: number) {
  let state = seed >>> 0;
  return (below: number): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) % below) as number;
  };
}

interface Expected {
  billId: string;
  amount: number;
  lines: { id: string; net: number }[];
}
const expected: Expected[] = [];

beforeAll(async () => {
  const staff = await createStaff("cashier", "allocation@example.et");
  const items: Item[] = [
    await menuItem("Espresso", "bar", 4_550),
    await menuItem("Gin", "bar", 23_333),
    await menuItem("Juice", "bar", 9_999),
    await menuItem("Firfir", "kitchen", 17_501),
    await menuItem("Kitfo", "kitchen", 61_250),
  ];
  const random = generator(703);
  const day = await openDayOn(DATE, at(DATE, "08:00"), staff.id);
  for (let n = 0; expected.length < BILLS; n += 1) {
    const allComped = random(20) === 0;
    const lines: LineSpec[] = Array.from({ length: 1 + random(7) }, () => {
      const item = items[random(items.length)]!;
      const quantity = 1 + random(4);
      const gross = item.price * quantity;
      const roll = random(10);
      if (allComped || roll === 0) return { item, quantity, comp: true };
      if (roll === 1) return { item, quantity, discount: 1 + random(gross) };
      return { item, quantity };
    });
    const net = (line: LineSpec) =>
      line.comp ? 0 : line.item.price * (line.quantity ?? 1) - (line.discount ?? 0);
    const due = lines.reduce((sum, line) => sum + net(line), 0);
    const billDiscount = due > 0 && random(3) === 0 ? 1 + random(due) : 0;
    // A comped bill paid anyway shares its amount equally (allocate's other rule).
    const amount = allComped ? (1 + random(3)) * 1_001 : due - billDiscount;
    // A payment is never 0 (`payment_amounts`): a bill with nothing to pay has none.
    const parts = amount === 0 ? 0 : amount > 2 ? 1 + random(3) : 1;
    const shares = Array.from({ length: parts }, (_, index) =>
      index < parts - 1 ? Math.floor(amount / parts) : amount - Math.floor(amount / parts) * index,
    );
    const created = await bill({
      dayId: day.id,
      ownerId: staff.id,
      tabName: `Generated ${n}`,
      lines,
      ...(billDiscount > 0 && { billDiscount }),
      payments: shares.map((share) => ({
        method: "cash" as const,
        amount: share,
        tip: random(2) * 500,
      })),
    });
    if (amount === 0) continue;
    expected.push({
      billId: created.bill.id,
      amount,
      lines: created.items.map((item, index) => ({ id: item.id, net: net(lines[index]!) })),
    });
  }
  await closeDayAt(day.id, at(DATE, "23:00"), staff.id);
});

describe("the station split in SQL (D5)", () => {
  it("equals allocate on 200 generated bills", async () => {
    const shares = await revenueLineShares(db, { from: DATE, to: DATE });
    const want = expected
      .flatMap(({ billId, amount, lines }) =>
        allocate(amount, lines).map((line) => ({ billId, lineId: line.id, amount: line.amount })),
      )
      .sort((a, b) =>
        a.billId === b.billId ? (a.lineId < b.lineId ? -1 : 1) : a.billId < b.billId ? -1 : 1,
      );
    expect(expected).toHaveLength(BILLS);
    expect(shares).toEqual(want);
  });

  it("shares each bill's amount exactly", async () => {
    const shares = await revenueLineShares(db, { from: DATE, to: DATE });
    for (const { billId, amount } of expected) {
      const total = shares
        .filter((share) => share.billId === billId)
        .reduce((sum, share) => sum + share.amount, 0);
      expect(total).toBe(amount);
    }
  });
});
