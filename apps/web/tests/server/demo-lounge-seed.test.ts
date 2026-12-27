import { hashPassword } from "@waldo/auth/server";
import { newId } from "@waldo/shared";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { seedDemoData } from "../../scripts/demo-data";
import { DEMO_RESERVATIONS, seedDemoLounge } from "../../scripts/demo-lounge";
import { seedDemoPayments } from "../../scripts/demo-payments";
import { seedDemoService } from "../../scripts/demo-service";

/**
 * `pnpm db:seed`'s lounge data (FEATURE-0507, task 7.1, EPIC-05/D17): v4's
 * three reservations and yesterday's cancelled one and no-show, booked by
 * the demo front desk on tables that have no demo bill.
 */

// 15:00 in Addis Ababa (UTC+3), the venue's default timezone.
const NOW = new Date("2026-12-26T12:00:00.000Z");

const byGuest = (guestName: string) =>
  db.reservation.findFirstOrThrow({
    where: { guestName },
    include: { table: { select: { label: true } }, section: { select: { name: true } } },
  });

afterEach(() => {
  vi.unstubAllEnvs();
});

beforeAll(async () => {
  await seedDemoData(db);
  await seedDemoService(db, { hashPassword, generateId: newId, now: NOW });
  await seedDemoPayments(db, { generateId: newId, now: NOW });
});

describe("seedDemoLounge", () => {
  it("refuses to run in production and writes nothing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(seedDemoLounge(db, { now: NOW })).rejects.toThrow(/not seeded in production/);
    expect(await db.reservation.count()).toBe(0);
  });

  it("adds the five reservations, and a second run on the same day adds nothing", async () => {
    expect(await seedDemoLounge(db, { now: NOW })).toEqual({ reservations: 5 });
    expect(await db.reservation.count()).toBe(DEMO_RESERVATIONS.length);
    const rows = await db.reservation.findMany({ orderBy: { id: "asc" } });

    expect(await seedDemoLounge(db, { now: NOW })).toEqual({ reservations: 0 });
    // Later the same local day, "tonight" is the same date.
    const later = new Date(NOW.getTime() + 8 * 60 * 60_000);
    expect(await seedDemoLounge(db, { now: later })).toEqual({ reservations: 0 });
    expect(await db.reservation.findMany({ orderBy: { id: "asc" } })).toEqual(rows);
  });

  it("books v4's three for tonight and in two days, in the venue's local time", async () => {
    expect(await byGuest("Henok Tilahun")).toMatchObject({
      partySize: 8,
      phone: "+251911700800",
      startsAt: new Date("2026-12-26T17:00:00.000Z"),
      endsAt: new Date("2026-12-26T20:00:00.000Z"),
      table: null,
      section: { name: "VIP" },
      note: "Birthday",
      status: "booked",
      overCapacityOk: false,
    });
    expect(await byGuest("Rahel Abebe")).toMatchObject({
      partySize: 4,
      startsAt: new Date("2026-12-26T16:00:00.000Z"),
      endsAt: new Date("2026-12-26T18:00:00.000Z"),
      table: null,
      section: { name: "Lounge" },
      status: "booked",
    });
    expect(await byGuest("Nardos Yilma")).toMatchObject({
      partySize: 6,
      startsAt: new Date("2026-12-28T18:00:00.000Z"),
      endsAt: new Date("2026-12-28T21:00:00.000Z"),
      table: { label: "L6" },
      section: null,
      status: "booked",
    });
  });

  it("ends yesterday's two with endedAt, so the Past view has rows", async () => {
    expect(await byGuest("Selam Haile")).toMatchObject({
      startsAt: new Date("2026-12-25T16:30:00.000Z"),
      status: "cancelled",
      endedAt: new Date("2026-12-25T12:30:00.000Z"),
      version: 1,
    });
    const noShow = await byGuest("Yared Mulugeta");
    expect(noShow).toMatchObject({
      startsAt: new Date("2026-12-25T17:30:00.000Z"),
      status: "no_show",
      endedAt: new Date("2026-12-25T18:15:00.000Z"),
      version: 1,
    });
    // Marked once past its start (D10).
    expect(noShow.endedAt!.getTime()).toBeGreaterThan(noShow.startsAt.getTime());
  });

  it("has the demo front desk book them all, seats none and opens no bill", async () => {
    const ruth = await db.user.findUniqueOrThrow({ where: { email: "ruth@demo.flamingo.test" } });
    const rows = await db.reservation.findMany();
    for (const row of rows) {
      expect(row.createdById).toBe(ruth.id);
      expect(row.createdAt.getTime()).toBeLessThan(Math.min(NOW.getTime(), row.startsAt.getTime()));
      expect(row).toMatchObject({ billId: null, seatedAt: null, seatedById: null });
      expect(row.endedAt === null).toBe(row.status === "booked");
    }
  });

  it("keeps off every table a demo bill is on", async () => {
    const billTables = new Set(
      (
        await db.bill.findMany({ where: { tableId: { not: null } }, select: { tableId: true } })
      ).map((bill) => bill.tableId),
    );
    expect(billTables.size).toBe(11);
    const booked = await db.reservation.findMany({
      where: { tableId: { not: null } },
      select: { tableId: true },
    });
    expect(booked.length).toBeGreaterThan(0);
    for (const { tableId } of booked) expect(billTables.has(tableId)).toBe(false);
  });

  it("leaves out a reservation whose table already has a booking in its window", async () => {
    const nardos = await byGuest("Nardos Yilma");
    await db.reservation.delete({ where: { id: nardos.id } });
    const clash = await db.reservation.create({
      data: {
        guestName: "Walk-in party",
        phone: "+251911000111",
        partySize: 4,
        tableId: nardos.tableId,
        startsAt: new Date(nardos.startsAt.getTime() - 60 * 60_000),
        endsAt: new Date(nardos.startsAt.getTime() + 60 * 60_000),
        createdById: nardos.createdById,
      },
    });

    expect(await seedDemoLounge(db, { now: NOW })).toEqual({ reservations: 0 });
    expect(await db.reservation.count({ where: { guestName: "Nardos Yilma" } })).toBe(0);

    // Once that booking is cancelled, its window is free again (D5).
    await db.reservation.update({
      where: { id: clash.id },
      data: { status: "cancelled", endedAt: NOW, version: { increment: 1 } },
    });
    expect(await seedDemoLounge(db, { now: NOW })).toEqual({ reservations: 1 });
    expect((await byGuest("Nardos Yilma")).tableId).toBe(nardos.tableId);
  });
});
