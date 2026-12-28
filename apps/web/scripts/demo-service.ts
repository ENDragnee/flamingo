// Flamingo's demo service data for `pnpm db:seed` (FEATURE-0309, task 9.1):
// the v2 prototype's staff (idea-board/v2/js/app.js), an open business day,
// its open bills and tabs with their rounds and tickets, the waiters' tables,
// the notifications those would have sent and one guest call. It needs the
// demo menu and tables from `demo-data.ts`, so `seedDemoData` runs first.
//
// One file with no relative imports, so `scripts/seed-demo.mjs` can load it
// with Node's type stripping.
import { billLabel, REJECT_REASON_TEXT, ticketLabel } from "@waldo/core/service";
import { REGULAR_SERVE } from "@waldo/core/menu";
import { withTx, type Db, type RejectReason, type Station, type Tx } from "@waldo/db";

/**
 * The password of every demo account. It opens only a development database:
 * `seed-demo.mjs` refuses to run when NODE_ENV is production.
 */
export const DEMO_PASSWORD = "flamingo demo";

/** v2's staff, less its admin: `pnpm seed:admin` makes the first admin. */
export const DEMO_STAFF = [
  { key: "W1", name: "Abel Tesfaye", role: "waiter", email: "abel@demo.flamingo.test" },
  { key: "W2", name: "Hana Girma", role: "waiter", email: "hana@demo.flamingo.test" },
  { key: "W3", name: "Mahlet Asfaw", role: "waiter", email: "mahlet@demo.flamingo.test" },
  { key: "W4", name: "Yonatan Desta", role: "waiter", email: "yonatan@demo.flamingo.test" },
  { key: "W5", name: "Eden Worku", role: "waiter", email: "eden@demo.flamingo.test" },
  { key: "W6", name: "Nahom Tefera", role: "waiter", email: "nahom@demo.flamingo.test" },
  { key: "X1", name: "Liya Mekonnen", role: "bartender", email: "liya@demo.flamingo.test" },
  { key: "C1", name: "Dawit Bekele", role: "cashier", email: "dawit@demo.flamingo.test" },
  { key: "K1", name: "Meron Alemu", role: "kitchen", email: "meron@demo.flamingo.test" },
  { key: "F1", name: "Ruth Assefa", role: "front_desk", email: "ruth@demo.flamingo.test" },
  { key: "H1", name: "Kebede Tadesse", role: "housekeeping", email: "kebede@demo.flamingo.test" },
] as const;

type StaffKey = (typeof DEMO_STAFF)[number]["key"];

/** v2's table assignments. */
const ASSIGNED: Record<string, StaffKey> = {
  L2: "W1",
  L1: "W2",
  L4: "W3",
  T2: "W4",
  T3: "W5",
  V2: "W6",
};

/** An order line: item name, quantity, and the serve when it is not "Regular". */
type Line = readonly [item: string, quantity: number, serve?: string];

/** A ticket's state. v2's "preparing" is `queued` here: stations go queued, ready, served. */
type TicketState = "queued" | "ready" | "served";

interface DemoRound {
  /** Minutes ago the round was approved, sent (pending) or rejected. */
  at: number;
  status: "pending" | "approved" | "rejected";
  lines: Line[];
  /** For approved rounds, each station's ticket state. */
  bar?: TicketState;
  kitchen?: TicketState;
  reject?: { reason: RejectReason; note: string };
}

interface DemoBill {
  table?: string;
  tab?: string;
  owner: StaffKey;
  /** Minutes ago it was opened. */
  opened: number;
  rounds: DemoRound[];
}

/** v2's open bills and tabs, as they stand mid-evening. */
export const DEMO_BILLS: DemoBill[] = [
  {
    table: "L2",
    owner: "W1",
    opened: 74,
    rounds: [
      {
        at: 68,
        status: "approved",
        lines: [
          ["Flamingo spritz", 2],
          ["St. George", 2],
          ["Chicken wings", 1],
        ],
        bar: "served",
        kitchen: "served",
      },
      {
        at: 9,
        status: "approved",
        lines: [
          ["Passion martini", 2],
          ["Loaded fries", 1],
        ],
        bar: "ready",
        kitchen: "served",
      },
    ],
  },
  {
    table: "L4",
    owner: "W3",
    opened: 22,
    rounds: [
      {
        at: 4,
        status: "pending",
        lines: [
          ["Negroni", 2],
          ["Chicken wings", 1],
          ["Ambo water", 2],
        ],
      },
    ],
  },
  {
    table: "L1",
    owner: "W2",
    opened: 40,
    rounds: [
      {
        at: 16,
        status: "approved",
        lines: [
          ["Special tibs", 1],
          ["Doro wat", 1],
          ["Tej sour", 2],
        ],
        bar: "queued",
        kitchen: "queued",
      },
      {
        at: 2,
        status: "pending",
        lines: [
          ["Mojito", 2],
          ["Fresh mango juice", 1],
        ],
      },
    ],
  },
  {
    table: "T2",
    owner: "W4",
    opened: 95,
    rounds: [
      {
        at: 88,
        status: "approved",
        lines: [
          ["Beyaynetu", 2],
          ["Habesha", 4],
          ["Fresh mango juice", 1],
        ],
        bar: "served",
        kitchen: "served",
      },
    ],
  },
  {
    tab: "Yonas",
    owner: "X1",
    opened: 50,
    rounds: [
      { at: 48, status: "approved", lines: [["St. George", 3]], bar: "served" },
      { at: 1, status: "approved", lines: [["Negroni", 1]], bar: "queued" },
    ],
  },
  {
    table: "T3",
    owner: "W5",
    opened: 30,
    rounds: [
      {
        at: 10,
        status: "approved",
        lines: [
          ["Grilled tilapia", 1],
          ["Beef sambusa, 3", 2],
          ["Fresh mango juice", 2],
        ],
        bar: "ready",
        kitchen: "queued",
      },
    ],
  },
  {
    table: "V2",
    owner: "W6",
    opened: 12,
    rounds: [
      {
        at: 4,
        status: "approved",
        lines: [
          ["Special tibs", 2],
          ["Loaded fries", 2],
          ["Tej", 2, "Bottle"],
        ],
        bar: "served",
        kitchen: "queued",
      },
    ],
  },
  {
    tab: "Dawit",
    owner: "X1",
    opened: 25,
    rounds: [
      {
        at: 2,
        status: "approved",
        lines: [
          ["Johnnie Walker Black", 2, "Double"],
          ["Ambo water", 1],
        ],
        bar: "queued",
      },
    ],
  },
  {
    tab: "Marta and friends",
    owner: "X1",
    opened: 18,
    rounds: [
      {
        at: 12,
        status: "rejected",
        lines: [
          ["Kitfo sliders", 2],
          ["Mojito", 3],
        ],
        reject: { reason: "item_unavailable", note: "Kitfo sliders" },
      },
    ],
  },
];

/** v2's guest call: table L2, a minute ago. */
const DEMO_CALL = { table: "L2", at: 1 };

/** v2's day: opened 10 hours ago by the cashier with a 2,000 birr float. */
const DEMO_DAY = { openedHoursAgo: 10, openingFloat: 200_000 };

/** Rows `seedDemoService` added, by kind. All zero when they were already there. */
export interface DemoServiceResult {
  staff: number;
  days: number;
  bills: number;
  rounds: number;
  tickets: number;
  notifications: number;
  calls: number;
}

export interface SeedDemoServiceOptions {
  /** The hash sign-in checks against, such as `hashPassword` from `@waldo/auth/server`. */
  hashPassword: (password: string) => Promise<string>;
  generateId: () => string;
  /** "Now" for the demo's times. */
  now?: Date;
  /**
   * Runs in the transaction just before the demo day is created, only on a
   * database that has never had a business day, with the demo staff's ids
   * by key and the demo day about to open (EPIC-07/D18: `pnpm db:seed`
   * passes the demo history here). Its counts are added to the result.
   */
  beforeDay?: (
    tx: Tx,
    staff: ReadonlyMap<StaffKey, string>,
    demoDay: { businessDate: Date; openedAt: Date },
  ) => Promise<Readonly<Record<string, number>>>;
}

/**
 * Adds the demo staff that are missing (matched on email; an existing account
 * is never changed), then, on a database that has never had a business day,
 * the open day with v2's bills, rounds, tickets, table assignments,
 * notifications and guest call. A second run adds nothing: once any day
 * exists, the service data is left alone, so closing the demo day does not
 * bring it back. Writes no audit entries. Ticket numbers start at B-1 and
 * K-1 for the day (DEC-0034), in the order the rounds were approved.
 */
export async function seedDemoService(
  db: Db,
  { hashPassword, generateId, now = new Date(), beforeDay }: SeedDemoServiceOptions,
): Promise<DemoServiceResult & Readonly<Record<string, number>>> {
  const added: DemoServiceResult & Record<string, number> = {
    staff: 0,
    days: 0,
    bills: 0,
    rounds: 0,
    tickets: 0,
    notifications: 0,
    calls: 0,
  };
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  await withTx(
    db,
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('seed-demo-service'))`;

      const staff = new Map<StaffKey, string>();
      for (const { key, name, role, email } of DEMO_STAFF) {
        const found = await tx.user.findUnique({ where: { email }, select: { id: true } });
        if (found) {
          staff.set(key, found.id);
          continue;
        }
        const id = generateId();
        await tx.user.create({ data: { id, name, email, role, mustChangePassword: false } });
        await tx.account.create({
          data: {
            id: generateId(),
            userId: id,
            accountId: id,
            providerId: "credential",
            password: passwordHash,
          },
        });
        staff.set(key, id);
        added.staff += 1;
      }

      if (await tx.businessDay.findFirst({ select: { id: true } })) return;

      const tables = new Map(
        (
          await tx.diningTable.findMany({
            where: { removedAt: null },
            select: { id: true, label: true },
          })
        ).map((table) => [table.label, table.id]),
      );
      const tableId = (label: string) => {
        const id = tables.get(label);
        if (!id) throw new Error(`Demo table ${label} is missing: run seedDemoData first`);
        return id;
      };

      async function serveOf([item, , serve = REGULAR_SERVE]: Line) {
        const found = await tx.menuServe.findFirst({
          where: { name: serve, item: { name: item } },
          select: {
            id: true,
            name: true,
            price: true,
            item: { select: { id: true, station: true } },
          },
        });
        if (!found) throw new Error(`Demo menu has no ${item} (${serve}): run seedDemoData first`);
        return found;
      }

      const cashier = staff.get("C1")!;
      const businessDate = new Date(now.toISOString().slice(0, 10));
      const openedAt = ago(DEMO_DAY.openedHoursAgo * 60);
      if (beforeDay) {
        const counts = await beforeDay(tx, staff, { businessDate, openedAt });
        for (const [kind, count] of Object.entries(counts)) {
          added[kind] = (added[kind] ?? 0) + count;
        }
      }
      const day = await tx.businessDay.create({
        data: {
          businessDate,
          openingFloat: DEMO_DAY.openingFloat,
          openedAt,
          openedById: cashier,
        },
      });
      added.days += 1;

      for (const [label, key] of Object.entries(ASSIGNED)) {
        await tx.diningTable.update({
          where: { id: tableId(label) },
          data: { waiterId: staff.get(key)! },
        });
      }

      // Approved rounds in the order the cashier approved them, so ticket
      // numbers count up the way the station saw them.
      const approvals: { billId: string; roundId: string; round: DemoRound; bill: DemoBill }[] = [];
      const lineIds = new Map<string, { id: string; station: Station }[]>();

      for (const bill of DEMO_BILLS) {
        const ownerId = staff.get(bill.owner)!;
        const created = await tx.bill.create({
          data: {
            kind: bill.table ? "table" : "tab",
            tableId: bill.table ? tableId(bill.table) : null,
            tabName: bill.tab ?? null,
            ownerId,
            businessDayId: day.id,
            openedAt: ago(bill.opened),
          },
        });
        added.bills += 1;

        for (const [index, round] of bill.rounds.entries()) {
          const decided = round.status !== "pending";
          const row = await tx.round.create({
            data: {
              billId: created.id,
              seq: index + 1,
              status: round.status,
              createdById: ownerId,
              createdAt: ago(round.at + 3),
              sentAt: ago(decided ? round.at + 1 : round.at),
              decidedAt: decided ? ago(round.at) : null,
              decidedById: decided ? cashier : null,
              rejectReason: round.reject?.reason ?? null,
              rejectNote: round.reject?.note ?? null,
            },
          });
          added.rounds += 1;

          const lines: { id: string; station: Station }[] = [];
          for (const line of round.lines) {
            const serve = await serveOf(line);
            const item = await tx.roundItem.create({
              data: {
                roundId: row.id,
                menuItemId: serve.item.id,
                serveId: serve.id,
                itemName: line[0],
                serveName: serve.name,
                station: serve.item.station,
                unitPrice: serve.price,
                quantity: line[1],
              },
            });
            lines.push({ id: item.id, station: serve.item.station });
          }
          lineIds.set(row.id, lines);

          if (round.status === "approved") {
            approvals.push({ billId: created.id, roundId: row.id, round, bill });
          }
          if (round.reject) {
            const reason = REJECT_REASON_TEXT[round.reject.reason];
            await tx.notification.create({
              data: {
                recipientId: ownerId,
                kind: "round_rejected",
                title: `${billLabel({ table: bill.table ? { label: bill.table } : null, tabName: bill.tab ?? null })}: round ${index + 1} was sent back`,
                body: `${reason}: ${round.reject.note}`,
                href: `/floor/bills/${created.id}`,
                entityType: "round",
                entityId: row.id,
                createdAt: ago(round.at),
              },
            });
            added.notifications += 1;
          }
        }
      }

      approvals.sort((a, b) => b.round.at - a.round.at);
      const counter: Record<Station, number> = { bar: 0, kitchen: 0 };

      for (const { billId, roundId, round, bill } of approvals) {
        const ownerId = staff.get(bill.owner)!;
        let allServed = true;
        for (const station of ["bar", "kitchen"] as const) {
          const state = round[station];
          const lines = lineIds.get(roundId)!.filter((line) => line.station === station);
          if (!state || lines.length === 0) continue;
          counter[station] += 1;
          const ticket = await tx.ticket.create({
            data: {
              roundId,
              businessDayId: day.id,
              station,
              number: counter[station],
              status: state,
              approvedAt: ago(round.at),
              readyAt: state === "queued" ? null : ago(Math.max(round.at - 6, 0)),
              servedAt: state === "served" ? ago(Math.max(round.at - 8, 0)) : null,
              servedById: state === "served" ? ownerId : null,
            },
          });
          added.tickets += 1;
          await tx.roundItem.updateMany({
            where: { id: { in: lines.map((line) => line.id) } },
            data: { ticketId: ticket.id },
          });
          if (state !== "served") allServed = false;
          if (state === "ready") {
            const where = bill.table ? `Table ${bill.table}` : bill.tab!;
            await tx.notification.create({
              data: {
                recipientId: ownerId,
                kind: "ticket_ready",
                title: `${where}: ${ticketLabel(station, counter[station])} is ready for pickup`,
                href: `/floor/bills/${billId}`,
                entityType: "ticket",
                entityId: ticket.id,
                createdAt: ago(Math.max(round.at - 6, 0)),
              },
            });
            added.notifications += 1;
          }
        }
        if (allServed)
          await tx.round.update({ where: { id: roundId }, data: { status: "served" } });
      }

      for (const station of ["bar", "kitchen"] as const) {
        await tx.ticketCounter.upsert({
          where: { businessDayId_station: { businessDayId: day.id, station } },
          create: { businessDayId: day.id, station, last: counter[station] },
          update: { last: counter[station] },
        });
      }

      const call = await tx.tableCall.create({
        data: { tableId: tableId(DEMO_CALL.table), createdAt: ago(DEMO_CALL.at) },
      });
      added.calls += 1;
      await tx.notification.create({
        data: {
          recipientId: staff.get(ASSIGNED[DEMO_CALL.table]!)!,
          kind: "table_call",
          title: `Table ${DEMO_CALL.table} is calling`,
          href: "/floor",
          entityType: "table-call",
          entityId: call.id,
          createdAt: ago(DEMO_CALL.at),
        },
      });
      added.notifications += 1;
    },
    { timeout: 60_000 },
  );

  return added;
}
