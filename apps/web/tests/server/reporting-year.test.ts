import { appendFileSync } from "node:fs";
import type { ExceptionsReport, RevenueReport, TipsReport } from "@waldo/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { createStaff, get, signedInStaff } from "./helpers";
import { menuItem } from "./reporting-revenue-helpers";
import { dataOf } from "./service-helpers";

/**
 * The reports over a generated year at EPIC-07/D15's scale (FEATURE-0711
 * task 11.2): 365 closed days of 150 bills, 1,200 lines and 200 payments,
 * two bill discounts and one manual payment a day, and 3,000 audit entries
 * a day. It takes about half a minute to write, so it runs only with
 * `REPORTING_YEAR=1`:
 *
 *     REPORTING_YEAR=1 REPORTING_YEAR_LOG=/tmp/year.log pnpm --filter @waldo/web exec \
 *       vitest run --project server tests/server/reporting-year.test.ts
 *
 * It writes each answer's time (the median of three) and checks the figures
 * add up with what was written. Room nights are not generated: 14 rooms
 * give about 5,000 folio lines a year, too few to matter.
 */
const enabled = process.env.REPORTING_YEAR === "1";

/** Prints a time, and appends it to the file `REPORTING_YEAR_LOG` names, if any. */
function report(line: string) {
  console.info(line);
  const file = process.env.REPORTING_YEAR_LOG;
  if (file) appendFileSync(file, `${line}\n`);
}

afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const FROM = "2025-01-01";
const TO = "2025-12-31";
const RANGE = `from=${FROM}&to=${TO}`;

let cookie = "";
const expected = { food: 0, tips: 0, cashTips: 0, discounts: 0 };

async function median(path: string) {
  const times: number[] = [];
  let response: Response | undefined;
  for (const _ of [1, 2, 3]) {
    const started = performance.now();
    response = await get(path, cookie);
    await response.clone().text();
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  if (response!.status !== 200)
    report(`${response!.status} ${(await response!.clone().text()).slice(0, 300)}`);
  report(
    `${path.split("?")[0]}: ${Math.round(times[1]!)} ms (${times.map(Math.round).join(", ")})`,
  );
  return response!;
}

describe.skipIf(!enabled)("the reports over a generated year (D15)", () => {
  beforeAll(async () => {
    const admin = await signedInStaff("admin", "year-admin@example.et");
    cookie = admin.cookie;
    const waiters = [];
    for (const name of ["a", "b", "c", "d", "e"]) {
      waiters.push((await createStaff("waiter", `year-${name}@example.et`)).id);
    }
    const items = [];
    for (let n = 0; n < 10; n += 1) {
      const station = n % 2 === 0 ? "bar" : "kitchen";
      items.push(await menuItem(`Year item ${n}`, station, 5_000 + n * 1_000));
    }
    await db.$executeRawUnsafe(`
      CREATE TEMP TABLE year_items (n int, id uuid, serve uuid, name text, station "Station", price int);
      CREATE TEMP TABLE year_staff (n int, id uuid);
      CREATE TEMP TABLE year_bills (g int, id uuid, round uuid, owner uuid, total int, split boolean);`);
    for (const [n, item] of items.entries()) {
      await db.$executeRawUnsafe(
        `INSERT INTO year_items VALUES ($1, $2::uuid, $3::uuid, $4, $5::"Station", $6)`,
        n,
        item.id,
        item.serveId,
        item.name,
        item.station,
        item.price,
      );
    }
    for (const [n, id] of waiters.entries()) {
      await db.$executeRawUnsafe(`INSERT INTO year_staff VALUES ($1, $2::uuid)`, n, id);
    }
    const started = performance.now();
    // One day at a time: a payment needs its day open (`payment_on_open_day`).
    await db.$executeRawUnsafe(`
      DO $$
      DECLARE d date; day uuid; opener uuid := '${admin.id}';
      BEGIN
        FOR d IN SELECT generate_series('${FROM}'::date, '${TO}'::date, '1 day')::date LOOP
          INSERT INTO "BusinessDay" ("id", "businessDate", "openingFloat", "openedAt", "openedById")
          VALUES (uuidv7(), d, 0, (d + time '08:00') AT TIME ZONE 'Africa/Addis_Ababa', opener)
          RETURNING "id" INTO day;
          TRUNCATE year_bills;
          INSERT INTO year_bills
            SELECT g, uuidv7(), uuidv7(), (SELECT "id" FROM year_staff WHERE "n" = g % 5),
                   (SELECT SUM(price) FROM year_items WHERE "n" IN (SELECT (g + k) % 10 FROM generate_series(0, 7) k))
                     - CASE WHEN g IN (7, 77) THEN 500 ELSE 0 END,
                   g % 3 = 0
            FROM generate_series(1, 150) g;
          INSERT INTO "Bill" ("id", "kind", "status", "tabName", "ownerId", "businessDayId", "openedAt", "closedAt")
            SELECT b."id", 'tab', 'paid', 'Guest ' || b.g, b.owner, day,
                   (d + time '12:00') AT TIME ZONE 'Africa/Addis_Ababa' + b.g * interval '4 minutes',
                   (d + time '13:00') AT TIME ZONE 'Africa/Addis_Ababa' + b.g * interval '4 minutes'
            FROM year_bills b;
          INSERT INTO "Round" ("id", "billId", "seq", "status", "createdById", "sentAt", "decidedAt", "decidedById")
            SELECT b.round, b."id", 1, 'served', b.owner, now(), now(), b.owner FROM year_bills b;
          INSERT INTO "RoundItem" ("id", "roundId", "menuItemId", "serveId", "itemName", "serveName", "station", "unitPrice", "quantity")
            SELECT uuidv7(), b.round, i."id", i.serve, i.name, 'Regular', i.station, i.price, 1
            FROM year_bills b CROSS JOIN generate_series(0, 7) k JOIN year_items i ON i."n" = (b.g + k) % 10;
          INSERT INTO "Adjustment" ("id", "billId", "kind", "value", "amount", "reason", "status", "requestedById")
            SELECT uuidv7(), b."id", 'discount_amount', 500, 500, 'Regular', 'applied', b.owner
            FROM year_bills b WHERE b.g IN (7, 77);
          WITH parts AS (
            SELECT b.*, p.idx, uuidv7() AS part,
                   CASE WHEN NOT b.split THEN b.total WHEN p.idx = 1 THEN b.total / 2 ELSE b.total - b.total / 2 END AS due
            FROM year_bills b CROSS JOIN generate_series(1, 2) p(idx)
            WHERE p.idx = 1 OR b.split
          ), inserted AS (
            INSERT INTO "BillPart" ("id", "billId", "index", "mode", "amountDue", "status", "paidAt")
            SELECT part, "id", idx, CASE WHEN split THEN 'even' ELSE 'whole' END::"SplitMode", due, 'paid', now()
            FROM parts RETURNING "id"
          )
          INSERT INTO "Payment" ("id", "billPartId", "method", "entry", "reference", "manualReason", "amount", "tip", "takenById", "businessDayId", "at")
            SELECT uuidv7(), part,
                   CASE WHEN g = 50 THEN 'telebirr' WHEN g % 2 = 0 THEN 'cash' ELSE 'card' END::"PaymentMethod",
                   CASE WHEN g = 50 THEN 'manual' WHEN g % 2 = 0 THEN 'counter' ELSE 'pos' END::"PaymentEntry",
                   CASE WHEN g = 50 THEN 'TB-' || g WHEN g % 2 = 1 THEN 'APP-' || g END,
                   CASE WHEN g = 50 THEN 'Phone confirmed' END,
                   due, CASE WHEN g % 4 = 0 AND idx = 1 THEN 1000 ELSE 0 END, owner, day,
                   (d + time '13:00') AT TIME ZONE 'Africa/Addis_Ababa' + g * interval '4 minutes'
            FROM parts WHERE EXISTS (SELECT 1 FROM inserted);
          UPDATE "BusinessDay" SET "status" = 'closed', "closedById" = opener,
                 "closedAt" = (d + time '23:30') AT TIME ZONE 'Africa/Addis_Ababa',
                 "expectedCash" = 0, "countedCash" = 0, "cashDifference" = 0
          WHERE "id" = day;
          INSERT INTO "AuditEntry" ("at", "actorId", "action", "entityType", "entityId")
            SELECT (d + time '08:00') AT TIME ZONE 'Africa/Addis_Ababa' + g * interval '15 seconds',
                   (SELECT "id" FROM year_staff WHERE "n" = g % 5),
                   (ARRAY['round.created', 'round.sent', 'payment.recorded', 'bill.closed', 'ticket.ready'])[1 + g % 5],
                   'bill', NULL
            FROM generate_series(1, 3000) g;
        END LOOP;
      END $$;`);
    // Fresh statistics, as autovacuum keeps them on a database that fills day by day:
    // without them the planner joins a year of rounds by the wrong index.
    await db.$executeRawUnsafe("ANALYZE");
    report(`wrote the year in ${Math.round((performance.now() - started) / 1000)} s`);
    const [row] = await db.$queryRaw<{ food: bigint; tips: bigint; cash_tips: bigint }[]>`
      SELECT SUM("amount") AS "food", SUM("tip") AS "tips",
             SUM("tip") FILTER (WHERE "method" = 'cash') AS "cash_tips"
      FROM "Payment" p JOIN "BusinessDay" d ON d."id" = p."businessDayId"
      WHERE d."businessDate" BETWEEN ${FROM}::date AND ${TO}::date`;
    expected.food = Number(row!.food);
    expected.tips = Number(row!.tips);
    expected.cashTips = Number(row!.cash_tips);
    expected.discounts = 365 * 2;
  }, 1_800_000);

  it("answers the revenue report, money received included, and adds up", async () => {
    const report = await dataOf<RevenueReport>(await median(`/api/v1/reports/revenue?${RANGE}`));
    expect(report.foodAndDrink.total).toBe(expected.food);
    expect(report.foodAndDrink.bar + report.foodAndDrink.kitchen).toBe(expected.food);
    expect(report.foodAndDrink.total).toBeGreaterThan(2 ** 31);
    expect(report.byDay).toHaveLength(365);
    const received = report.received.methods.reduce((sum, method) => sum + method.amount, 0);
    expect(received).toBe(expected.food);
  }, 120_000);

  it("answers the tips report, and it adds up", async () => {
    const report = await dataOf<TipsReport>(await median(`/api/v1/reports/tips?${RANGE}`));
    expect(report.total).toBe(expected.tips);
    expect(report.owners.reduce((sum, owner) => sum + owner.cashTips, 0)).toBe(expected.cashTips);
    expect(report.owners.reduce((sum, owner) => sum + owner.paidBills, 0)).toBe(365 * 150);
  }, 120_000);

  it("answers the exceptions report, a page and the totals", async () => {
    const report = await dataOf<ExceptionsReport>(
      await median(`/api/v1/reports/exceptions?${RANGE}`),
    );
    expect(report.exceptions).toHaveLength(50);
    expect(report.totals.find((total) => total.kind === "discount")?.count).toBe(
      expected.discounts,
    );
    expect(report.totals.find((total) => total.kind === "manual_payment")?.count).toBe(365);
  }, 120_000);

  it("answers the exports", async () => {
    for (const report of ["revenue", "tips", "exceptions"]) {
      const response = await median(`/api/v1/reports/${report}/export?${RANGE}`);
      expect(response.status).toBe(200);
    }
  }, 300_000);

  it("pages the audit log over a year of entries", async () => {
    const first = await dataOf<{ nextCursor: string }>(await median(`/api/v1/audit?${RANGE}`));
    const second = await median(
      `/api/v1/audit?${RANGE}&cursor=${encodeURIComponent(first.nextCursor)}`,
    );
    expect(second.status).toBe(200);
    const filtered = await median(`/api/v1/audit?${RANGE}&group=money`);
    expect(filtered.status).toBe(200);
  }, 120_000);

  it("answers the dashboard", async () => {
    expect((await median("/api/v1/reports/dashboard")).status).toBe(200);
  }, 60_000);
});
