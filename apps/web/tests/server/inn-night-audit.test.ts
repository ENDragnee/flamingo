import { withTx } from "@waldo/db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/[[...route]]/route";
import { nightAudit } from "@/server/api/inn/night-audit";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { ORIGIN, signedInStaff } from "./helpers";
import {
  addBooking,
  addRoom,
  addRoomType,
  at,
  checkInOk,
  nightsOf,
  settle,
} from "./inn-stays-helpers";
import { call, listen } from "./service-helpers";

/**
 * The `night-audit` job (FEATURE-0604, task 4.2; guest-folio spec, "Nightly
 * charges"; room-inventory spec, "Rate rises mid-stay"; EPIC-06/D12) through
 * the mounted `/api/cron/night-audit` route and its wiring, against a real
 * database with a fixed clock (UTC+3, check-out at 11:00). Each test has
 * stays of its own and runs the job over all of them.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const desk = await signedInStaff("front_desk", "audit-desk@example.et");

let now = at("2027-04-12", "16:00");
beforeEach(() => {
  vi.spyOn(clock, "now").mockImplementation(() => now);
});

const standard = await addRoomType("Standard", 240_000);

const runJob = (authorization = `Bearer ${process.env.CRON_SECRET}`) =>
  GET(new Request(`${ORIGIN}/api/cron/night-audit`, { headers: { authorization } }));
const run = async () => {
  const response = await runJob();
  expect(response.status).toBe(200);
  return ((await response.json()) as { data: Record<string, unknown> }).data;
};

/** A stay checked in on `checkInDate` at 16:00, with its first night. */
async function stayFrom(checkInDate: string, checkOutDate: string) {
  now = at(checkInDate, "16:00");
  const room = await addRoom(standard.id);
  const booking = await addBooking(desk.id, {
    roomTypeId: standard.id,
    checkInDate,
    checkOutDate,
  });
  return checkInOk(booking.id, room.id, desk.cookie);
}

describe("GET /api/cron/night-audit", () => {
  it("needs the cron secret", async () => {
    expect((await runJob("Bearer wrong")).status).toBe(401);
  });

  it("Second night: posted at the check-out time the next day, by nobody, and signalled", async () => {
    const stay = await stayFrom("2027-04-12", "2027-04-15");
    now = at("2027-04-13", "10:59");
    expect(await run()).toMatchObject({ ran: true, currentNight: "2027-04-12", nights: 0 });
    expect(await nightsOf(stay.folio.id)).toHaveLength(1);

    now = at("2027-04-13", "11:00");
    const live = listen(["frontdesk", "housekeeping"]);
    expect(await run()).toMatchObject({ ran: true, currentNight: "2027-04-13", nights: 1 });
    expect(await nightsOf(stay.folio.id)).toEqual([
      { night: "2027-04-12", amount: 240_000, postedById: desk.id },
      { night: "2027-04-13", amount: 240_000, postedById: null },
    ]);
    const line = await db.folioLine.findFirstOrThrow({
      where: { folioId: stay.folio.id, nightDate: new Date("2027-04-13T00:00:00Z") },
    });
    expect(line.description).toBe("Night of 13 Apr · Standard");
    expect(live.heard).toEqual([["frontdesk", { type: "folio.changed", id: stay.folio.id }]]);
    live.stop();
  });

  it("The job runs twice in one hour: each night is on the folio once", async () => {
    const stay = await stayFrom("2027-04-20", "2027-04-23");
    now = at("2027-04-22", "11:05");
    expect(await run()).toMatchObject({ ran: true });
    now = at("2027-04-22", "11:40");
    const live = listen(["frontdesk"]);
    expect(await run()).toMatchObject({ ran: true, stays: 0, nights: 0 });
    expect(live.heard).toEqual([]);
    live.stop();
    expect((await nightsOf(stay.folio.id)).map(({ night }) => night)).toEqual([
      "2027-04-20",
      "2027-04-21",
      "2027-04-22",
    ]);
  });

  it("A run that overlaps another's does nothing", async () => {
    await stayFrom("2027-05-01", "2027-05-03");
    now = at("2027-05-02", "12:00");
    const result = await withTx(db, async (tx) => {
      const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtext('flamingo:cron:night-audit')) AS locked`;
      expect(lock?.locked).toBe(true);
      return nightAudit!();
    });
    expect(result).toEqual({ ran: false });
    expect(await run()).toMatchObject({ ran: true, nights: 1 });
  });

  it("Rate rises mid-stay: the first night keeps its rate, later nights post at the new one", async () => {
    const suite = await addRoomType("Suite", 350_000);
    now = at("2027-06-01", "16:00");
    const room = await addRoom(suite.id);
    const booking = await addBooking(desk.id, {
      roomTypeId: suite.id,
      checkInDate: "2027-06-01",
      checkOutDate: "2027-06-04",
    });
    const stay = await checkInOk(booking.id, room.id, desk.cookie);
    await db.roomType.update({ where: { id: suite.id }, data: { nightlyRate: 380_000 } });
    now = at("2027-06-02", "11:00");
    await run();
    expect((await nightsOf(stay.folio.id)).map(({ amount }) => amount)).toEqual([350_000, 380_000]);
  });

  it("A night on or after the departure date is never posted, and an ended stay is left alone", async () => {
    const overdue = await stayFrom("2027-07-01", "2027-07-03");
    const leaving = await stayFrom("2027-07-01", "2027-07-02");
    await settle(leaving.folio.id, desk.id);
    now = at("2027-07-02", "10:00");
    expect(
      (
        await call("POST", `/api/v1/inn/bookings/${leaving.booking.id}/check-out`, desk.cookie, {
          version: leaving.booking.version,
        })
      ).status,
    ).toBe(200);

    // Three days after the overdue stay's departure, still checked in.
    now = at("2027-07-06", "12:00");
    await run();
    expect((await nightsOf(overdue.folio.id)).map(({ night }) => night)).toEqual([
      "2027-07-01",
      "2027-07-02",
    ]);
    expect((await nightsOf(leaving.folio.id)).map(({ night }) => night)).toEqual(["2027-07-01"]);
    expect(await run()).toMatchObject({ ran: true, stays: 0, nights: 0 });
  });

  it("runs while the day is not open: its nights have no business day", async () => {
    expect(await db.businessDay.count({ where: { status: "open" } })).toBe(0);
    expect(await db.folioLine.count({ where: { businessDayId: { not: null } } })).toBe(0);
  });
});
