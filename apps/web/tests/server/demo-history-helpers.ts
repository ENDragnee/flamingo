import type { Db } from "@waldo/db";
import { inject } from "vitest";
import { db } from "@/server/db";
import { testDatabaseUrl } from "@waldo/testing/db";

/**
 * Every CHECK constraint of `tables`, evaluated against their rows from the
 * constraint's own definition in `pg_constraint`: the ones some row fails,
 * as "Table.constraint".
 */
export async function failingChecksOf(tables: readonly string[]): Promise<string[]> {
  const checks = await db.$queryRaw<{ table: string; name: string; definition: string }[]>`
    SELECT c.relname AS "table", k.conname AS name, pg_get_constraintdef(k.oid) AS definition
    FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
    WHERE k.contype = 'c' AND c.relname = ANY(${[...tables]})`;
  const failing: string[] = [];
  for (const check of checks) {
    const condition = check.definition.replace(/^CHECK\s*/, "");
    const [row] = await db.$queryRawUnsafe<{ count: bigint }[]>(
      `SELECT count(*) AS count FROM "${check.table}" WHERE NOT ${condition}`,
    );
    if (row!.count > 0n) failing.push(`${check.table}.${check.name}`);
  }
  return failing;
}

/**
 * A second database for this test file, cloned from the migrated template
 * like the file's own (`@waldo/testing/db/setup`), so one file can seed with
 * and without the history and compare. Drop it with `drop()`.
 */
export async function secondDatabase(
  createDb: (url: string) => Db,
): Promise<{ client: Db; drop: () => Promise<void> }> {
  const url = new URL(testDatabaseUrl());
  const name = `${url.pathname.slice(1)}_plain`;
  if (!/^[a-z_][a-z0-9_]{0,40}$/.test(name)) throw new Error(`Bad database name ${name}`);
  const template = inject("waldoTestDatabase").template;
  await db.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await db.$executeRawUnsafe(`CREATE DATABASE ${name} TEMPLATE ${template}`);
  url.pathname = `/${name}`;
  const client = createDb(url.toString());
  return {
    client,
    drop: async () => {
      await client.$disconnect();
      await db.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}

/**
 * What the other demo seeds wrote, without ids or numbers, which differ
 * between databases: the open demo day with its bills, rounds, tickets,
 * adjustments, parts and payments, its ticket counters, the notifications
 * and guest calls, the lounge's reservations, and the inn's rooms, bookings
 * and folios.
 */
export async function demoSide(client: Db) {
  const day = await client.businessDay.findFirstOrThrow({
    where: { status: "open" },
    select: {
      id: true,
      businessDate: true,
      openingFloat: true,
      openedAt: true,
      openedBy: { select: { email: true } },
      ticketCounters: { select: { station: true, last: true }, orderBy: { station: "asc" } },
    },
  });
  const payment = {
    method: true,
    entry: true,
    amount: true,
    tip: true,
    manualReason: true,
    isOverpayment: true,
    reviewedAt: true,
    at: true,
  } as const;
  const bills = await client.bill.findMany({
    where: { businessDayId: day.id },
    orderBy: [{ openedAt: "asc" }, { tabName: "asc" }, { table: { label: "asc" } }],
    select: {
      kind: true,
      status: true,
      tabName: true,
      openedAt: true,
      closedAt: true,
      voidReason: true,
      table: { select: { label: true, waiter: { select: { email: true } } } },
      owner: { select: { email: true } },
      rounds: {
        orderBy: { seq: "asc" },
        select: {
          seq: true,
          status: true,
          createdAt: true,
          sentAt: true,
          decidedAt: true,
          rejectReason: true,
          rejectNote: true,
          items: {
            orderBy: [{ itemName: "asc" }, { serveName: "asc" }],
            select: {
              itemName: true,
              serveName: true,
              station: true,
              unitPrice: true,
              quantity: true,
              ticket: { select: { station: true, number: true } },
            },
          },
          tickets: {
            orderBy: { station: "asc" },
            select: {
              station: true,
              number: true,
              status: true,
              approvedAt: true,
              readyAt: true,
              servedAt: true,
            },
          },
        },
      },
      adjustments: {
        orderBy: { requestedAt: "asc" },
        select: { kind: true, value: true, amount: true, reason: true, status: true },
      },
      parts: {
        orderBy: { index: "asc" },
        select: {
          index: true,
          mode: true,
          amountDue: true,
          status: true,
          paidAt: true,
          payments: { select: payment, orderBy: { at: "asc" } },
          charges: { select: { method: true, amount: true, tip: true, status: true } },
        },
      },
    },
  });
  const notifications = await client.notification.findMany({
    orderBy: [{ createdAt: "asc" }, { title: "asc" }],
    select: {
      kind: true,
      title: true,
      body: true,
      createdAt: true,
      recipient: { select: { email: true } },
    },
  });
  const calls = await client.tableCall.findMany({
    select: { status: true, createdAt: true, table: { select: { label: true } } },
  });
  const reservations = await client.reservation.findMany({
    orderBy: [{ startsAt: "asc" }, { guestName: "asc" }],
    select: {
      guestName: true,
      phone: true,
      partySize: true,
      startsAt: true,
      endsAt: true,
      status: true,
      note: true,
      section: { select: { name: true } },
      table: { select: { label: true } },
      bill: { select: { status: true, table: { select: { label: true } } } },
    },
  });
  const rooms = await client.room.findMany({
    orderBy: { number: "asc" },
    select: {
      number: true,
      status: true,
      version: true,
      outOfOrderNote: true,
      roomType: { select: { name: true } },
      statusLog: { orderBy: { at: "asc" }, select: { from: true, to: true, at: true } },
    },
  });
  const bookings = await client.booking.findMany({
    orderBy: [{ checkInDate: "asc" }, { guest: { fullName: "asc" } }],
    select: {
      guests: true,
      checkInDate: true,
      checkOutDate: true,
      status: true,
      checkedInAt: true,
      checkedOutAt: true,
      guest: { select: { fullName: true } },
      room: { select: { number: true } },
      folio: {
        select: {
          status: true,
          closedAt: true,
          lines: {
            orderBy: [{ postedAt: "asc" }, { kind: "asc" }, { amount: "asc" }],
            select: { kind: true, description: true, amount: true, nightDate: true },
          },
          payments: { select: payment, orderBy: { at: "asc" } },
        },
      },
    },
  });
  const { id: _id, ...demoDay } = day;
  return { demoDay, bills, notifications, calls, reservations, rooms, bookings };
}
