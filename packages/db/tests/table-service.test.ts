import { newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, describe, expect, it } from "vitest";
import { createDb, withTx, type Station, type Tx } from "../src";

/**
 * The table service rules the database holds (FEATURE-0301, tasks 1.1 and
 * 1.2; EPIC-03/D4, D5; DEC-0034): from `init`, one open bill and one open
 * call per table; from `table_service`, one draft per bill, no ticket
 * without an approved round, and ticket numbers per day and station.
 */
const db = createDb({ url: testDatabaseUrl(), poolMax: 4 });
afterAll(() => db.$disconnect());

const user = (role = "waiter") => {
  const id = newId();
  return db.user.create({ data: { id, name: role, email: `${id}@example.et`, role } });
};
const cashier = await user("cashier");
const waiter = await user();

/** A closed day, so the next one can open (`business_day_one_open`). */
const day = () =>
  db.businessDay.create({
    data: {
      businessDate: new Date("2026-12-26"),
      openingFloat: 0,
      openedById: cashier.id,
      status: "closed",
      closedAt: new Date(),
      closedById: cashier.id,
      expectedCash: 0,
      countedCash: 0,
      cashDifference: 0,
    },
  });
const today = await day();

const table = async () => {
  const section = await db.section.create({ data: { name: `S ${newId()}`, sortOrder: 0 } });
  return db.diningTable.create({
    data: { label: `T${newId().slice(-8)}`, sectionId: section.id, seats: 4, qrCode: newId() },
  });
};
const bill = async (businessDayId = today.id) =>
  db.bill.create({
    data: { kind: "tab", tabName: "Abebe", ownerId: waiter.id, businessDayId },
  });
const round = (billId: string, seq: number, status: "draft" | "pending" | "approved" = "draft") =>
  db.round.create({ data: { billId, seq, status, createdById: waiter.id } });
const ticket = (roundId: string, businessDayId: string, number: number, station: Station = "bar") =>
  db.ticket.create({ data: { roundId, businessDayId, station, number } });

/** The next ticket number, as approval takes it (EPIC-03/D5). */
const nextNumber = async (tx: Tx, businessDayId: string, station: Station) => {
  const [row] = await tx.$queryRaw<{ last: number }[]>`
    INSERT INTO "TicketCounter" ("businessDayId", "station", "last")
    VALUES (${businessDayId}::uuid, ${station}::"Station", 1)
    ON CONFLICT ("businessDayId", "station")
    DO UPDATE SET "last" = "TicketCounter"."last" + 1
    RETURNING "last"`;
  return row!.last;
};

describe("bills (init)", () => {
  it("refuses a second open bill on a table, and allows one once the first is closed", async () => {
    const { id: tableId } = await table();
    const open = () =>
      db.bill.create({
        data: { kind: "table", tableId, ownerId: waiter.id, businessDayId: today.id },
      });
    const first = await open();
    await expect(open()).rejects.toMatchObject({ code: "P2002" });
    await db.bill.update({
      where: { id: first.id },
      data: { status: "paid", closedAt: new Date() },
    });
    await expect(open()).resolves.toMatchObject({ tableId });
  });

  it("needs a table for a table bill and a name for a tab (bill_kind_shape)", async () => {
    const base = { ownerId: waiter.id, businessDayId: today.id };
    await expect(db.bill.create({ data: { ...base, kind: "table" } })).rejects.toThrow(
      /bill_kind_shape/,
    );
    await expect(db.bill.create({ data: { ...base, kind: "tab" } })).rejects.toThrow(
      /bill_kind_shape/,
    );
  });
});

describe("rounds", () => {
  it('needs a note to reject for "other" (round_reject_note, init)', async () => {
    const { id } = await round((await bill()).id, 1, "pending");
    await expect(
      db.round.update({ where: { id }, data: { status: "rejected", rejectReason: "other" } }),
    ).rejects.toThrow(/round_reject_note/);
  });

  it("refuses a second draft on a bill (round_one_draft_per_bill)", async () => {
    const { id: billId } = await bill();
    await round(billId, 1);
    await expect(round(billId, 2)).rejects.toMatchObject({ code: "P2002" });
    // A sent round leaves room for the next draft.
    await round(billId, 3, "pending");
    await expect(round((await bill()).id, 1)).resolves.toMatchObject({ status: "draft" });
  });
});

describe("tickets", () => {
  it("are refused for a round that is not approved (ticket_needs_approved_round)", async () => {
    const { id: billId } = await bill();
    for (const status of ["draft", "pending"] as const) {
      const { id } = await round(billId, status === "draft" ? 1 : 2, status);
      await expect(ticket(id, today.id, 1)).rejects.toThrow(/ticket_needs_approved_round/);
    }
    expect(await db.ticket.count({ where: { round: { billId } } })).toBe(0);
  });

  it("are made in approval's order: round approved first, then its tickets", async () => {
    const { id: billId } = await bill();
    const pending = await round(billId, 1, "pending");
    const made = await withTx(db, async (tx) => {
      await tx.round.update({ where: { id: pending.id }, data: { status: "approved" } });
      return tx.ticket.create({
        data: { roundId: pending.id, businessDayId: today.id, station: "kitchen", number: 900 },
      });
    });
    expect(made).toMatchObject({ status: "queued", businessDayId: today.id });
  });

  it("belong to their bill's business day", async () => {
    const other = await day();
    const { id } = await round((await bill()).id, 1, "approved");
    await expect(ticket(id, other.id, 1)).rejects.toThrow(/ticket_needs_approved_round/);
  });

  it("are numbered once per day and station", async () => {
    const { id } = await round((await bill()).id, 1, "approved");
    await ticket(id, today.id, 7);
    await expect(ticket(id, today.id, 7)).rejects.toMatchObject({ code: "P2002" });
    await expect(ticket(id, today.id, 7, "kitchen")).resolves.toMatchObject({ number: 7 });
  });
});

describe("TicketCounter", () => {
  it("counts 1, 2, 3 per day and station, and starts again at 1 on the next day", async () => {
    const monday = await day();
    const tuesday = await day();
    const numbers = await withTx(db, async (tx) => [
      await nextNumber(tx, monday.id, "bar"),
      await nextNumber(tx, monday.id, "kitchen"),
      await nextNumber(tx, monday.id, "bar"),
      await nextNumber(tx, monday.id, "bar"),
      await nextNumber(tx, tuesday.id, "bar"),
      await nextNumber(tx, tuesday.id, "kitchen"),
    ]);
    expect(numbers).toEqual([1, 1, 2, 3, 1, 1]);
  });

  it("leaves no gap after an approval that rolls back", async () => {
    const { id } = await day();
    await withTx(db, (tx) => nextNumber(tx, id, "bar"));
    await expect(
      withTx(db, async (tx) => {
        await nextNumber(tx, id, "bar");
        throw new Error("approval failed");
      }),
    ).rejects.toThrow("approval failed");
    expect(await withTx(db, (tx) => nextNumber(tx, id, "bar"))).toBe(2);
  });

  it("gives two approvals at once different numbers", async () => {
    const { id } = await day();
    const numbers = await Promise.all(
      Array.from({ length: 4 }, () => withTx(db, (tx) => nextNumber(tx, id, "kitchen"))),
    );
    expect(numbers.sort()).toEqual([1, 2, 3, 4]);
  });
});

describe("guest calls (init)", () => {
  it("refuse a second open call on a table (table_call_one_open)", async () => {
    const { id: tableId } = await table();
    const first = await db.tableCall.create({ data: { tableId } });
    await expect(db.tableCall.create({ data: { tableId } })).rejects.toMatchObject({
      code: "P2002",
    });
    await db.tableCall.update({ where: { id: first.id }, data: { status: "attended" } });
    await expect(db.tableCall.create({ data: { tableId } })).resolves.toMatchObject({
      status: "open",
    });
  });
});
