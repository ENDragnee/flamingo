// Flamingo's demo history for `pnpm db:seed` (FEATURE-0710, task 10.1,
// EPIC-07/D18): 28 closed business days before the demo day, so every report
// preset up to Last month has something to show. Each day the demo cashier
// opens with a 2,000 birr float; the demo waiters and the bartender serve
// bills on the demo tables and two tabs, every round approved with its
// tickets and served; the bills are paid by cash, card at the POS, and
// Telebirr and CBE Birr through `simulated` charges, with tips on about half;
// and the day is closed with its `DayMethodTotal` rows and cash count, as
// `closeDay` writes them. Across the days: discounts under and over the
// limit, comps, a void with a sent round, rejected rounds sent again, a
// manual CBE Birr payment and a typed card, and an overpayment.
//
// `seedDemoService` calls it through its `beforeDay` option, inside its
// transaction and only on a database that has never had a business day,
// just before it opens the demo day: `payment_on_open_day` refuses payments
// on a closed day and `business_day_one_open` allows one open day, so the
// history must be written first. The rows are written as the use cases
// write them, so every CHECK and trigger holds. Unlike the other demo seeds
// it writes the audit entries those use cases write, because they are what
// the audit log and the exceptions report show. It adds no notification,
// reservation, room, booking or folio, and its references start `hist-` and
// `SIM-HIST-`, apart from `demo-payments`' `SIM-DEMO-`.
//
// Counts and choices come from a generator seeded by each day's date, so a
// date's history is the same on every machine.
//
// One file with no relative imports, so `scripts/seed-demo.mjs` can load it
// with Node's type stripping.
import { billTotals, needsApproval, splitEvenly, type TotalAdjustment } from "@waldo/core/billing";
import { REGULAR_SERVE } from "@waldo/core/menu";
import type {
  AdjustmentKind,
  PaymentEntry,
  PaymentMethod,
  Prisma,
  RejectReason,
  Station,
  Tx,
} from "@waldo/db";

/** How many closed days the history adds before the demo day. */
export const HISTORY_DAYS = 28;

/** The float the demo cashier counts in each morning, in santim. */
export const HISTORY_FLOAT = 200_000;

/** `VenueSettings.discountLimit`'s column default, for a database with no settings row. */
const DEFAULT_DISCOUNT_LIMIT = 20_000;

/** The demo staff the history uses, by `demo-service.ts`'s keys. */
const WAITERS = ["W1", "W2", "W3", "W4", "W5", "W6"] as const;
const BARTENDER = "X1";
const CASHIER = "C1";

/** The demo floor's tables (`demo-data.ts`). */
const TABLES = [
  "L1",
  "L2",
  "L3",
  "L4",
  "L5",
  "L6",
  "T1",
  "T2",
  "T3",
  "T4",
  "V1",
  "V2",
  "B1",
  "B2",
  "B3",
] as const;

const TAB_NAMES = [
  "Yonas",
  "Marta and friends",
  "Bereket",
  "Tigist",
  "Henok",
  "Samuel",
  "Rahel",
  "Kidist",
] as const;

/** The demo menu's items the history orders, with the serve when it is not "Regular". */
type MenuChoice = readonly [item: string, serve?: string];

const BAR_CHOICES: MenuChoice[] = [
  ["St. George"],
  ["Habesha"],
  ["Walia"],
  ["Flamingo spritz"],
  ["Passion martini"],
  ["Negroni"],
  ["Mojito"],
  ["Tej sour"],
  ["Ambo water"],
  ["Coca-Cola"],
  ["Fresh mango juice"],
  ["Macchiato"],
  ["Johnnie Walker Black", "Single"],
];

const KITCHEN_CHOICES: MenuChoice[] = [
  ["Chicken wings"],
  ["Loaded fries"],
  ["Special tibs"],
  ["Doro wat"],
  ["Beyaynetu"],
  ["Grilled tilapia"],
  ["Beef sambusa, 3"],
  ["Kitfo"],
  ["Shiro"],
];

/** What a history day shows besides plain paid bills. */
export type Special =
  | { kind: "discount"; adjustment: AdjustmentPlan }
  /** A comp on one unit of `item`, which the bill's first round orders. */
  | { kind: "comp"; item: string; reason: string }
  | { kind: "void"; reason: string }
  | { kind: "rejected"; reason: RejectReason; note: string | null }
  | { kind: "manual"; review: boolean }
  | { kind: "typed_card"; review: boolean }
  | { kind: "overpayment" }
  | { kind: "cash_difference"; difference: number; note: string };

export interface AdjustmentPlan {
  kind: Exclude<AdjustmentKind, "comp">;
  /** Basis points for a percentage, santim for an amount. */
  value: number;
  /** On the bill's first line, else the whole bill. */
  onLine?: boolean;
  /** Above the limit: the bill gets a large dinner, so the discount waits for admin. */
  large?: boolean;
  reason: string;
}

/** Under the 200 birr default limit. */
const SMALL_DISCOUNT: AdjustmentPlan = {
  kind: "discount_amount",
  value: 10_000,
  reason: "Regular guest",
};
/** Above it: waits for admin, who approves it. */
const LARGE_DISCOUNT: AdjustmentPlan = {
  kind: "discount_percent",
  value: 2_500,
  large: true,
  reason: "Corporate dinner; the manager agreed 25% off",
};

/** Each day's specials, by day index (0 is the oldest, 27 the day before the demo day). */
export const HISTORY_SPECIALS: Readonly<Record<number, readonly Special[]>> = {
  2: [{ kind: "rejected", reason: "item_unavailable", note: "Kitfo" }],
  3: [{ kind: "discount", adjustment: SMALL_DISCOUNT }],
  4: [{ kind: "comp", item: "Macchiato", reason: "The macchiato came out cold" }],
  5: [
    {
      kind: "cash_difference",
      difference: -5_000,
      note: "50 birr short: change given twice at the counter",
    },
  ],
  6: [{ kind: "discount", adjustment: LARGE_DISCOUNT }],
  7: [{ kind: "manual", review: true }],
  8: [{ kind: "rejected", reason: "wrong_table", note: null }],
  9: [
    {
      kind: "discount",
      adjustment: {
        kind: "discount_percent",
        value: 1_000,
        onLine: true,
        reason: "Dish took too long",
      },
    },
  ],
  10: [
    {
      kind: "void",
      reason: "The guests left before the food came; nothing was served",
    },
  ],
  11: [{ kind: "typed_card", review: true }],
  12: [{ kind: "comp", item: "St. George", reason: "Birthday beer on the house" }],
  14: [{ kind: "rejected", reason: "needs_clarification", note: "Which juice?" }],
  15: [{ kind: "discount", adjustment: SMALL_DISCOUNT }],
  16: [{ kind: "overpayment" }],
  17: [
    {
      kind: "cash_difference",
      difference: 2_000,
      note: "20 birr over: a guest left change on the counter",
    },
  ],
  18: [
    {
      kind: "discount",
      adjustment: {
        kind: "discount_amount",
        value: 40_000,
        large: true,
        reason: "Wedding party; the manager promised 400 birr off",
      },
    },
  ],
  19: [{ kind: "rejected", reason: "other", note: "Ordered twice by mistake" }],
  20: [{ kind: "comp", item: "Fresh mango juice", reason: "Spilled juice replaced" }],
  21: [{ kind: "discount", adjustment: SMALL_DISCOUNT }],
  24: [{ kind: "rejected", reason: "item_unavailable", note: "Grilled tilapia" }],
  // Above the 200 birr limit, so it waits for admin.
  25: [{ kind: "comp", item: "Loaded fries", reason: "Kitchen sent the wrong dish" }],
  26: [{ kind: "manual", review: false }],
  27: [{ kind: "typed_card", review: false }],
};

const MANUAL_REASON = "The CBE Birr charge did not answer; the guest showed the bank's SMS";
const TYPED_CARD_REASON = "The card reader could not reach the provider; the card was typed in";

/** Rows the history added, by kind (a type, so it is a `Record<string, number>`). */
export type DemoHistoryResult = {
  days: number;
  bills: number;
  rounds: number;
  tickets: number;
  adjustments: number;
  parts: number;
  charges: number;
  payments: number;
  dayTotals: number;
  auditEntries: number;
};

export interface DemoHistoryOptions {
  generateId: () => string;
}

/** The demo day `seedDemoService` is about to open. */
export interface DemoDay {
  businessDate: Date;
  openedAt: Date;
}

/**
 * The `beforeDay` step of `seedDemoService` that writes the demo history:
 * 28 closed days before `demoDay`, oldest first. Writes nothing when a
 * business day already exists, and refuses to run when NODE_ENV is
 * production, as `seed-demo.mjs` does.
 */
export function demoHistory({ generateId }: DemoHistoryOptions) {
  return async (
    tx: Tx,
    staff: ReadonlyMap<string, string>,
    demoDay: DemoDay,
  ): Promise<DemoHistoryResult> => {
    if (process.env.NODE_ENV === "production") {
      throw new Error("The demo history is demo data; it is not seeded in production.");
    }
    const added: DemoHistoryResult = {
      days: 0,
      bills: 0,
      rounds: 0,
      tickets: 0,
      adjustments: 0,
      parts: 0,
      charges: 0,
      payments: 0,
      dayTotals: 0,
      auditEntries: 0,
    };
    if (await tx.businessDay.findFirst({ select: { id: true } })) return added;

    const people = await peopleOf(tx, staff);
    const menu = await menuOf(tx);
    const tables = await tablesOf(tx);
    const settings = await tx.venueSettings.findUnique({
      where: { id: 1 },
      select: { discountLimit: true },
    });
    const limit = settings?.discountLimit ?? DEFAULT_DISCOUNT_LIMIT;
    const audit: Prisma.AuditEntryCreateManyInput[] = [];

    for (let index = 0; index < HISTORY_DAYS; index += 1) {
      const date = addDays(demoDay.businessDate, index - HISTORY_DAYS);
      const next = index + 1 < HISTORY_DAYS ? addDays(date, 1) : null;
      const plan = planDay({
        index,
        date,
        nextOpen: next ? openingOf(next) : null,
        demoOpenedAt: demoDay.openedAt,
        people,
        menu,
        tables,
        limit,
        generateId,
      });
      await writeDay(tx, plan, tables, added);
      audit.push(...plan.audit);
    }

    audit.sort((a, b) => (a.at as Date).getTime() - (b.at as Date).getTime());
    const { count } = await tx.auditEntry.createMany({ data: audit });
    added.auditEntries += count;
    return added;
  };
}

// ---------------------------------------------------------------------------
// Who and what

interface Person {
  id: string;
  name: string;
}

interface People {
  cashier: Person;
  waiters: Person[];
  bartender: Person;
  /** The demo admin, who approves discounts and reviews payments, when there is one. */
  admin: Person | null;
}

async function peopleOf(tx: Tx, staff: ReadonlyMap<string, string>): Promise<People> {
  const keys = [CASHIER, BARTENDER, ...WAITERS];
  const ids = keys.map((key) => {
    const id = staff.get(key);
    if (!id) throw new Error(`Demo account ${key} is missing: run seedDemoService first`);
    return id;
  });
  const rows = await tx.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const person = (key: string) => byId.get(staff.get(key)!)!;
  const admin = await tx.user.findFirst({
    where: { role: "admin", banned: false },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, name: true },
  });
  return {
    cashier: person(CASHIER),
    bartender: person(BARTENDER),
    waiters: WAITERS.map(person),
    admin,
  };
}

interface Serve {
  id: string;
  name: string;
  price: number;
  itemId: string;
  itemName: string;
  station: Station;
}

interface Menu {
  bar: Serve[];
  kitchen: Serve[];
}

async function menuOf(tx: Tx): Promise<Menu> {
  async function serveOf([item, serve = REGULAR_SERVE]: MenuChoice): Promise<Serve> {
    const found = await tx.menuServe.findFirst({
      where: { name: serve, retiredAt: null, item: { name: item } },
      select: {
        id: true,
        name: true,
        price: true,
        item: { select: { id: true, name: true, station: true } },
      },
    });
    if (!found) throw new Error(`Demo menu has no ${item} (${serve}): run seedDemoData first`);
    return {
      id: found.id,
      name: found.name,
      price: found.price,
      itemId: found.item.id,
      itemName: found.item.name,
      station: found.item.station,
    };
  }
  const bar: Serve[] = [];
  for (const choice of BAR_CHOICES) bar.push(await serveOf(choice));
  const kitchen: Serve[] = [];
  for (const choice of KITCHEN_CHOICES) kitchen.push(await serveOf(choice));
  return { bar, kitchen };
}

async function tablesOf(tx: Tx): Promise<Map<string, string>> {
  const rows = await tx.diningTable.findMany({
    where: { removedAt: null, label: { in: [...TABLES] } },
    select: { id: true, label: true },
  });
  const tables = new Map(rows.map((row) => [row.label, row.id]));
  for (const label of TABLES) {
    if (!tables.has(label))
      throw new Error(`Demo table ${label} is missing: run seedDemoData first`);
  }
  return tables;
}

// ---------------------------------------------------------------------------
// Planning a day, in memory

/** A small, fast generator (mulberry32) seeded by a day's date. */
function generatorFor(date: string) {
  let seed = 2166136261;
  for (const char of `hist-${date}`) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Random = ReturnType<typeof generatorFor>;

const int = (random: Random, min: number, max: number) =>
  min + Math.floor(random() * (max - min + 1));
const pick = <T>(random: Random, list: readonly T[]): T => list[int(random, 0, list.length - 1)]!;

const MINUTE = 60_000;
const at = (start: Date, minutes: number) => new Date(start.getTime() + minutes * MINUTE);

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * MINUTE);
}

const dateText = (date: Date) => date.toISOString().slice(0, 10);

/** 11:00 in Addis Ababa (UTC+3) on the day's date. */
function openingOf(date: Date): Date {
  return new Date(`${dateText(date)}T08:00:00.000Z`);
}

/** 23:30 there, or a quarter of an hour before the demo day opens, if that is earlier. */
function closingOf(date: Date, demoOpenedAt: Date): Date {
  const planned = new Date(`${dateText(date)}T20:30:00.000Z`).getTime();
  return new Date(Math.min(planned, demoOpenedAt.getTime() - 15 * MINUTE));
}

interface LinePlan {
  id: string;
  serve: Serve;
  quantity: number;
}

interface TicketPlan {
  id: string;
  station: Station;
  approvedAt: Date;
  readyAt: Date | null;
  servedAt: Date | null;
  status: "served" | "cancelled";
  number: number;
}

interface RoundPlan {
  id: string;
  seq: number;
  status: "served" | "approved" | "rejected";
  createdAt: Date;
  sentAt: Date;
  decidedAt: Date;
  rejectReason: RejectReason | null;
  rejectNote: string | null;
  lines: LinePlan[];
  tickets: TicketPlan[];
}

interface AdjustmentRow {
  id: string;
  kind: AdjustmentKind;
  value: number;
  amount: number;
  roundItemId: string | null;
  reason: string;
  requestedAt: Date;
  decidedById: string | null;
  decidedAt: Date | null;
}

interface PaymentPlan {
  id: string;
  method: PaymentMethod;
  entry: PaymentEntry;
  amount: number;
  tip: number;
  reference: string | null;
  manualReason: string | null;
  isOverpayment: boolean;
  chargeId: string | null;
  takenById: string;
  at: Date;
  reviewedAt: Date | null;
  reviewedById: string | null;
}

interface ChargePlan {
  id: string;
  method: "telebirr" | "cbe_birr";
  amount: number;
  tip: number;
  phoneMasked: string;
  txRef: string;
  providerRef: string;
  status: "succeeded";
  requestedById: string;
  createdAt: Date;
  expiresAt: Date;
  settledAt: Date;
  lastCheckedAt: Date;
}

interface PartPlan {
  id: string;
  index: number;
  mode: "whole" | "even";
  amountDue: number;
  paidAt: Date;
  charges: ChargePlan[];
  payments: PaymentPlan[];
}

interface BillPlan {
  id: string;
  table: string | null;
  tabName: string | null;
  owner: Person;
  status: "paid" | "voided";
  openedAt: Date;
  closedAt: Date;
  voidReason: string | null;
  rounds: RoundPlan[];
  adjustments: AdjustmentRow[];
  parts: PartPlan[];
}

interface DayPlan {
  id: string;
  date: Date;
  openedAt: Date;
  closedAt: Date;
  cashier: Person;
  bills: BillPlan[];
  totals: {
    method: PaymentMethod;
    amount: number;
    tips: number;
    count: number;
  }[];
  counters: { station: Station; last: number }[];
  expectedCash: number;
  countedCash: number;
  closeNote: string | null;
  audit: Prisma.AuditEntryCreateManyInput[];
}

interface PlanInput {
  index: number;
  date: Date;
  /** The next history day's opening, when there is one: when admin reviews. */
  nextOpen: Date | null;
  demoOpenedAt: Date;
  people: People;
  menu: Menu;
  tables: Map<string, string>;
  limit: number;
  generateId: () => string;
}

/** The longest a bill takes from opening to its last payment, in minutes, with room to spare. */
const BILL_MINUTES = 180;

/** In the order `closeDay` writes them (`METHOD_ORDER`). */
const METHOD_ORDER = ["cash", "card", "telebirr", "cbe_birr", "mpesa", "room"] as const;

const TIPS = [2_000, 3_000, 5_000, 5_000, 10_000, 10_000, 15_000, 20_000];

function planDay(input: PlanInput): DayPlan {
  const { index, date, people, generateId } = input;
  const day = dateText(date);
  const random = generatorFor(day);
  const openedAt = openingOf(date);
  const closedAt = closingOf(date, input.demoOpenedAt);
  const specials = [...(HISTORY_SPECIALS[index] ?? [])];
  const billSpecials = specials.filter((special) => special.kind !== "cash_difference");
  const dayId = generateId();
  const audit: Prisma.AuditEntryCreateManyInput[] = [];
  const entry = (
    moment: Date,
    actor: Person,
    action: string,
    target: { type: string; id: string },
    before: Prisma.InputJsonValue | null,
    after: Prisma.InputJsonValue | null,
  ) => {
    audit.push({
      at: moment,
      actorId: actor.id,
      actorLabel: actor.name,
      action,
      entityType: target.type,
      entityId: target.id,
      ...(before !== null && { before }),
      ...(after !== null && { after }),
    });
  };

  entry(openedAt, people.cashier, "day.opened", { type: "business-day", id: dayId }, null, {
    businessDate: day,
    openingFloat: HISTORY_FLOAT,
  });

  // 8 to 20 table bills and two tabs, opened through the day.
  const tableCount = int(random, 8, 20);
  const total = tableCount + 2;
  const window = closedAt.getTime() - openedAt.getTime() - (15 + BILL_MINUTES) * MINUTE;
  const starts = Array.from({ length: total }, (_, k) =>
    Math.floor(15 + (window / MINUTE) * ((k + random()) / total)),
  );
  // Tables in a shuffled order, each used at most twice and hours apart.
  const order: string[] = [...TABLES];
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = int(random, 0, i);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const tabAt = new Set([int(random, 0, total - 1)]);
  while (tabAt.size < 2) tabAt.add(int(random, 0, total - 1));

  const bills: BillPlan[] = [];
  let tableIndex = 0;
  let tabIndex = int(random, 0, TAB_NAMES.length - 1);
  let charges = 0;
  for (let k = 0; k < total; k += 1) {
    const isTab = tabAt.has(k);
    const special = isTab ? undefined : billSpecials.shift();
    const table = isTab ? null : order[tableIndex++ % order.length]!;
    const tabName = isTab ? TAB_NAMES[tabIndex++ % TAB_NAMES.length]! : null;
    const owner = isTab ? people.bartender : pick(random, people.waiters);
    const start = at(openedAt, starts[k]!);
    bills.push(
      planBill({
        input,
        random,
        day,
        dayId,
        table,
        tabName,
        owner,
        start,
        special,
        entry,
        nextCharge: () => (charges += 1),
      }),
    );
  }

  // Ticket numbers count up from B-1 and K-1 in the order rounds were approved (DEC-0034).
  const tickets = bills
    .flatMap((bill) => bill.rounds.flatMap((round) => round.tickets))
    .sort((a, b) => a.approvedAt.getTime() - b.approvedAt.getTime());
  const last: Record<Station, number> = { bar: 0, kitchen: 0 };
  for (const ticket of tickets) ticket.number = last[ticket.station] += 1;

  // `closeDay`: one total per method that took money, overpayments left out;
  // expected cash is the float plus the cash payments and their tips.
  const counted = bills.flatMap((bill) =>
    bill.parts.flatMap((part) => part.payments.filter((payment) => !payment.isOverpayment)),
  );
  const totals = METHOD_ORDER.flatMap((method) => {
    const paid = counted.filter((payment) => payment.method === method);
    if (paid.length === 0) return [];
    return [
      {
        method,
        amount: paid.reduce((sum, payment) => sum + payment.amount, 0),
        tips: paid.reduce((sum, payment) => sum + payment.tip, 0),
        count: paid.length,
      },
    ];
  });
  const cash = totals.find((row) => row.method === "cash");
  const expectedCash = HISTORY_FLOAT + (cash ? cash.amount + cash.tips : 0);
  const difference = specials.find((special) => special.kind === "cash_difference");
  const cashDifference = difference?.difference ?? 0;
  const countedCash = expectedCash + cashDifference;
  const closeNote = difference?.note ?? null;
  entry(
    closedAt,
    people.cashier,
    "day.closed",
    { type: "business-day", id: dayId },
    { status: "open" },
    {
      status: "closed",
      expectedCash,
      countedCash,
      cashDifference,
      note: closeNote,
    },
  );

  return {
    id: dayId,
    date,
    openedAt,
    closedAt,
    cashier: people.cashier,
    bills,
    totals,
    counters: (["bar", "kitchen"] as const)
      .filter((station) => last[station] > 0)
      .map((station) => ({ station, last: last[station] })),
    expectedCash,
    countedCash,
    closeNote,
    audit,
  };
}

interface BillInput {
  input: PlanInput;
  random: Random;
  day: string;
  dayId: string;
  table: string | null;
  tabName: string | null;
  owner: Person;
  start: Date;
  special: Special | undefined;
  entry: (
    moment: Date,
    actor: Person,
    action: string,
    target: { type: string; id: string },
    before: Prisma.InputJsonValue | null,
    after: Prisma.InputJsonValue | null,
  ) => void;
  nextCharge: () => number;
}

function planBill(bill: BillInput): BillPlan {
  const { input, random, owner, start, special, entry } = bill;
  const { people, generateId } = input;
  const cashier = people.cashier;
  const billId = generateId();

  // The rounds: one to three, each approved, made and served.
  const roundCount = special?.kind === "void" ? 2 : pick(random, [1, 1, 1, 2, 2, 3]);
  const rounds: RoundPlan[] = [];
  let compLine: string | null = null;
  const add = (lines: LinePlan[], serve: Serve, quantity: number): string => {
    const line = lines.find((row) => row.serve.id === serve.id);
    if (line) {
      line.quantity = quantity;
      return line.id;
    }
    const id = generateId();
    lines.push({ id, serve, quantity });
    return id;
  };
  let t = 2;
  for (let seq = 1; seq <= roundCount; seq += 1) {
    const lines = linesOf(random, input.menu, bill.tabName !== null, generateId);
    // What a special needs on the bill, whatever else was ordered: a dinner
    // large enough for a large discount to be above the limit, a dish for a
    // small one to come off, the item a comp is on.
    if (seq === 1 && special?.kind === "discount") {
      const extra: [string, number][] = special.adjustment.large
        ? [
            ["Special tibs", 3],
            ["Negroni", 4],
          ]
        : [["Doro wat", 1]];
      for (const [item, quantity] of extra) add(lines, serveNamed(input.menu, item), quantity);
    }
    if (seq === 1 && special?.kind === "comp") {
      compLine = add(lines, serveNamed(input.menu, special.item), 1);
      // Something left to pay once it is comped.
      if (lines.length === 1) add(lines, serveNamed(input.menu, "Beyaynetu"), 1);
    }
    const createdAt = at(start, t);
    let sentAt = at(start, t + 1);
    let decidedAt = at(start, t + 2 + int(random, 0, 2));
    const roundId = generateId();

    // A round sent back, edited and sent again: the round loses its
    // rejection (EPIC-03/D4); only the audit entry keeps it.
    if (seq === 1 && special?.kind === "rejected") {
      const rejectedAt = at(start, t + 2);
      entry(
        rejectedAt,
        cashier,
        "round.rejected",
        { type: "round", id: roundId },
        { status: "pending" },
        { status: "rejected", reason: special.reason, note: special.note },
      );
      sentAt = at(start, t + 5);
      decidedAt = at(start, t + 6);
    }

    // The void: the second round is sent, and the bill is voided before it
    // is approved, which rejects it and cancels the first round's tickets.
    const voided = special?.kind === "void";
    if (voided && seq === 2) {
      rounds.push({
        id: roundId,
        seq,
        status: "rejected",
        createdAt,
        sentAt,
        decidedAt: at(start, t + 3),
        rejectReason: "other",
        rejectNote: "Bill voided",
        lines,
        tickets: [],
      });
      break;
    }

    const tickets: TicketPlan[] = [];
    let done = decidedAt;
    for (const station of ["bar", "kitchen"] as const) {
      if (!lines.some((line) => line.serve.station === station)) continue;
      if (voided) {
        tickets.push({
          id: generateId(),
          station,
          approvedAt: decidedAt,
          readyAt: null,
          servedAt: null,
          status: "cancelled",
          number: 0,
        });
        continue;
      }
      const readyAt = at(decidedAt, int(random, 6, 15));
      const servedAt = at(readyAt, int(random, 1, 4));
      if (servedAt > done) done = servedAt;
      tickets.push({
        id: generateId(),
        station,
        approvedAt: decidedAt,
        readyAt,
        servedAt,
        status: "served",
        number: 0,
      });
    }
    rounds.push({
      id: roundId,
      seq,
      status: voided ? "approved" : "served",
      createdAt,
      sentAt,
      decidedAt,
      rejectReason: null,
      rejectNote: null,
      lines,
      tickets,
    });
    t = (done.getTime() - start.getTime()) / MINUTE + int(random, 8, 20);
  }

  if (special?.kind === "void") {
    const closedAt = at(start, t + 3);
    entry(
      closedAt,
      cashier,
      "bill.voided",
      { type: "bill", id: billId },
      { status: "open" },
      {
        status: "voided",
        reason: special.reason,
        roundsRejected: 1,
        ticketsCancelled: rounds[0]!.tickets.length,
      },
    );
    return {
      id: billId,
      table: bill.table,
      tabName: bill.tabName,
      owner,
      status: "voided",
      openedAt: start,
      closedAt,
      voidReason: special.reason,
      rounds,
      adjustments: [],
      parts: [],
    };
  }

  // Adjustments, asked for once the food is out (EPIC-04/D5).
  const lines = rounds.flatMap((round) =>
    round.lines.map((line) => ({
      id: line.id,
      unitPrice: line.serve.price,
      quantity: line.quantity,
      serve: line.serve,
    })),
  );
  let moment = t - 5;
  const adjustments: AdjustmentRow[] = [];
  const applied: TotalAdjustment[] = [];
  const adjust = (
    plan: { kind: AdjustmentKind; value: number; reason: string },
    roundItemId: string | null,
  ) => {
    const id = generateId();
    const requestedAt = at(start, moment);
    const candidate = { id, kind: plan.kind, value: plan.value, roundItemId };
    const totals = billTotals(lines, [...applied, candidate]);
    const amount = totals.amounts.get(id) ?? 0;
    const waits = needsApproval(totals.discountTotal, input.limit);
    // Above the limit it waits for admin; with no admin it is left out. A
    // bill it would leave owing nothing is left alone: a payment is never 0.
    if ((waits && !people.admin) || totals.total <= 0) return;
    const after = {
      billId,
      kind: plan.kind,
      value: plan.value,
      amount,
      roundItemId,
      reason: plan.reason,
      status: waits ? "pending_approval" : "applied",
    };
    entry(
      requestedAt,
      owner,
      waits ? "adjustment.requested" : "adjustment.applied",
      { type: "adjustment", id },
      null,
      after,
    );
    let decidedAt: Date | null = null;
    if (waits) {
      decidedAt = at(start, moment + 4);
      entry(
        decidedAt,
        people.admin!,
        "adjustment.approved",
        { type: "adjustment", id },
        { status: "pending_approval" },
        { billId, status: "applied", amount, reason: plan.reason },
      );
    }
    adjustments.push({
      id,
      kind: plan.kind,
      value: plan.value,
      amount,
      roundItemId,
      reason: plan.reason,
      requestedAt,
      decidedById: waits ? people.admin!.id : null,
      decidedAt,
    });
    applied.push(candidate);
  };
  if (special?.kind === "discount") {
    const { adjustment } = special;
    adjust(adjustment, adjustment.onLine ? lines[0]!.id : null);
  }
  if (special?.kind === "comp") {
    adjust({ kind: "comp", value: 0, reason: special.reason }, compLine);
  }
  if (adjustments.length > 0) moment += 6;

  // The parts (D3), with the applied amounts as `makeParts` writes them back.
  const totals = billTotals(lines, applied);
  for (const adjustment of adjustments) {
    adjustment.amount = totals.amounts.get(adjustment.id) ?? 0;
  }
  const paymentSpecial =
    special?.kind === "manual" || special?.kind === "typed_card" || special?.kind === "overpayment";
  const split = paymentSpecial ? 1 : pick(random, [1, 1, 1, 1, 1, 1, 2, 2, 3]);
  const amounts = split === 1 ? [totals.total] : splitEvenly(totals.total, split);
  let paidAt = at(start, moment + int(random, 10, 25));
  const parts: PartPlan[] = [];
  for (const [i, amountDue] of amounts.entries()) {
    const part: PartPlan = {
      id: generateId(),
      index: i + 1,
      mode: split === 1 ? "whole" : "even",
      amountDue,
      paidAt,
      charges: [],
      payments: [],
    };
    payPart({ bill, part, special: i === 0 ? special : undefined, billId });
    parts.push(part);
    paidAt = at(part.paidAt, int(random, 1, 3));
  }
  const closedAt = parts.reduce(
    (latest, part) => (part.paidAt > latest ? part.paidAt : latest),
    parts[0]!.paidAt,
  );

  return {
    id: billId,
    table: bill.table,
    tabName: bill.tabName,
    owner,
    status: "paid",
    openedAt: start,
    closedAt,
    voidReason: null,
    rounds,
    adjustments,
    parts,
  };
}

function serveNamed(menu: Menu, item: string): Serve {
  const serve = [...menu.bar, ...menu.kitchen].find((row) => row.itemName === item);
  if (!serve) throw new Error(`The demo history orders no ${item}`);
  return serve;
}

/** A round's lines: drinks only on a tab, drinks and food at a table. */
function linesOf(
  random: Random,
  menu: Menu,
  barOnly: boolean,
  generateId: () => string,
): LinePlan[] {
  const count = int(random, 1, 4);
  const lines: LinePlan[] = [];
  for (let i = 0; i < count; i += 1) {
    const kitchen = !barOnly && random() < 0.45;
    const serve = pick(random, kitchen ? menu.kitchen : menu.bar);
    if (lines.some((line) => line.serve.id === serve.id)) continue;
    lines.push({
      id: generateId(),
      serve,
      quantity: int(random, 1, kitchen ? 2 : 4),
    });
  }
  return lines;
}

/** How a part is paid (D4, D8, D10), with its charge and audit entries. */
function payPart({
  bill,
  part,
  special,
  billId,
}: {
  bill: BillInput;
  part: PartPlan;
  special: Special | undefined;
  billId: string;
}): void {
  const { input, random, day, owner, entry } = bill;
  const { people, generateId } = input;
  const cashier = people.cashier;
  const tip = random() < 0.5 ? pick(random, TIPS) : 0;
  const base = {
    amount: part.amountDue,
    isOverpayment: false,
    reviewedAt: null,
    reviewedById: null,
  };
  // Admin reviews the next morning, on the next history day.
  const review = (paymentId: string, flag: "manual" | "overpayment", payment: PaymentPlan) => {
    if (!people.admin || !input.nextOpen) return;
    const reviewedAt = at(input.nextOpen, 60);
    payment.reviewedAt = reviewedAt;
    payment.reviewedById = people.admin.id;
    entry(
      reviewedAt,
      people.admin,
      "payment.reviewed",
      { type: "payment", id: paymentId },
      { reviewedAt: null },
      {
        billId,
        flag,
        method: payment.method,
        amount: payment.amount,
        reference: payment.reference,
        reviewedAt: reviewedAt.toISOString(),
      },
    );
  };
  const charge = (method: "telebirr" | "cbe_birr", amount: number, chargeTip: number) => {
    const n = bill.nextCharge();
    const createdAt = at(part.paidAt, -1);
    const row: ChargePlan = {
      id: generateId(),
      method,
      amount: amount + chargeTip,
      tip: chargeTip,
      phoneMasked: `09•••••${int(random, 100, 999)}`,
      txRef: `hist-${day}-${n}`,
      providerRef: `SIM-HIST-${day}-${n}`,
      status: "succeeded",
      requestedById: owner.id,
      createdAt,
      expiresAt: at(createdAt, 1.5),
      settledAt: part.paidAt,
      lastCheckedAt: part.paidAt,
    };
    part.charges.push(row);
    return row;
  };

  if (special?.kind === "manual" || special?.kind === "typed_card") {
    const manual = special.kind === "manual";
    const payment: PaymentPlan = {
      ...base,
      id: generateId(),
      method: manual ? "cbe_birr" : "card",
      entry: manual ? "manual" : "pos",
      tip,
      reference: manual
        ? `FT${day.replace(/-/g, "").slice(2)}HIST${int(random, 10, 99)}`
        : `AP${int(random, 100_000, 999_999)}`,
      manualReason: manual ? MANUAL_REASON : TYPED_CARD_REASON,
      chargeId: null,
      takenById: cashier.id,
      at: part.paidAt,
    };
    part.payments.push(payment);
    entry(part.paidAt, cashier, "payment.manual", { type: "payment", id: payment.id }, null, {
      billId,
      method: payment.method,
      amount: part.amountDue,
      tip,
      entry: payment.entry,
      reference: payment.reference,
      reason: payment.manualReason,
    });
    if (special.review) review(payment.id, "manual", payment);
    return;
  }

  if (special?.kind === "overpayment") {
    // A Telebirr charge that timed out, the part then paid in cash, and the
    // provider's late success recorded as an overpayment (D9).
    const late = charge("telebirr", part.amountDue, tip);
    late.createdAt = at(part.paidAt, -6);
    late.expiresAt = at(late.createdAt, 1.5);
    const lateAt = at(part.paidAt, 4);
    late.settledAt = lateAt;
    late.lastCheckedAt = lateAt;
    part.payments.push({
      ...base,
      id: generateId(),
      method: "cash",
      entry: "counter",
      tip,
      reference: null,
      manualReason: null,
      chargeId: null,
      takenById: cashier.id,
      at: part.paidAt,
    });
    const overpayment: PaymentPlan = {
      ...base,
      id: generateId(),
      method: "telebirr",
      entry: "gateway",
      tip,
      reference: late.providerRef,
      manualReason: null,
      isOverpayment: true,
      chargeId: late.id,
      takenById: owner.id,
      at: lateAt,
    };
    part.payments.push(overpayment);
    review(overpayment.id, "overpayment", overpayment);
    return;
  }

  const method = pick(random, [
    "cash",
    "cash",
    "cash",
    "cash",
    "card",
    "card",
    "card",
    "telebirr",
    "telebirr",
    "cbe_birr",
  ] as const);
  if (method === "telebirr" || method === "cbe_birr") {
    const row = charge(method, part.amountDue, tip);
    part.payments.push({
      ...base,
      id: generateId(),
      method,
      entry: "gateway",
      tip,
      reference: row.providerRef,
      manualReason: null,
      chargeId: row.id,
      takenById: owner.id,
      at: part.paidAt,
    });
    return;
  }
  part.payments.push({
    ...base,
    id: generateId(),
    method,
    entry: method === "cash" ? "counter" : "pos",
    tip,
    reference: method === "card" ? `AP${int(random, 100_000, 999_999)}` : null,
    manualReason: null,
    chargeId: null,
    takenById: cashier.id,
    at: part.paidAt,
  });
}

// ---------------------------------------------------------------------------
// Writing a day

/**
 * Writes one planned day in the order the use cases do: the open day, its
 * bills, rounds approved before their tickets (`ticket_needs_approved_round`),
 * the lines, the served rounds, adjustments, parts, charges and payments
 * while the day is open (`payment_on_open_day`), the ticket counters and
 * `DayMethodTotal` rows still while it is open (`day_method_total_frozen`),
 * then the close (`business_day_closed_final` allows one).
 */
async function writeDay(
  tx: Tx,
  plan: DayPlan,
  tables: ReadonlyMap<string, string>,
  added: DemoHistoryResult,
): Promise<void> {
  await tx.businessDay.create({
    data: {
      id: plan.id,
      businessDate: new Date(dateText(plan.date)),
      openingFloat: HISTORY_FLOAT,
      openedAt: plan.openedAt,
      openedById: plan.cashier.id,
    },
  });
  added.days += 1;

  const bills = plan.bills;
  const rounds = bills.flatMap((bill) => bill.rounds.map((round) => ({ bill, round })));

  added.bills += (
    await tx.bill.createMany({
      data: bills.map((bill) => ({
        id: bill.id,
        kind: bill.table ? "table" : "tab",
        status: bill.status,
        tableId: bill.table ? tables.get(bill.table)! : null,
        tabName: bill.tabName,
        ownerId: bill.owner.id,
        businessDayId: plan.id,
        openedAt: bill.openedAt,
        closedAt: bill.closedAt,
        voidedById: bill.status === "voided" ? plan.cashier.id : null,
        voidReason: bill.voidReason,
        version: 1,
      })),
    })
  ).count;

  added.rounds += (
    await tx.round.createMany({
      data: rounds.map(({ bill, round }) => ({
        id: round.id,
        billId: bill.id,
        seq: round.seq,
        status: round.status === "rejected" ? "rejected" : "approved",
        createdById: bill.owner.id,
        createdAt: round.createdAt,
        sentAt: round.sentAt,
        decidedAt: round.decidedAt,
        decidedById: plan.cashier.id,
        rejectReason: round.rejectReason,
        rejectNote: round.rejectNote,
        version: 1,
      })),
    })
  ).count;

  added.tickets += (
    await tx.ticket.createMany({
      data: rounds.flatMap(({ bill, round }) =>
        round.tickets.map((ticket) => ({
          id: ticket.id,
          roundId: round.id,
          businessDayId: plan.id,
          station: ticket.station,
          number: ticket.number,
          status: ticket.status,
          approvedAt: ticket.approvedAt,
          readyAt: ticket.readyAt,
          servedAt: ticket.servedAt,
          servedById: ticket.status === "served" ? bill.owner.id : null,
        })),
      ),
    })
  ).count;

  await tx.roundItem.createMany({
    data: rounds.flatMap(({ round }) =>
      round.lines.map((line) => ({
        id: line.id,
        roundId: round.id,
        menuItemId: line.serve.itemId,
        serveId: line.serve.id,
        ticketId: round.tickets.find((ticket) => ticket.station === line.serve.station)?.id ?? null,
        itemName: line.serve.itemName,
        serveName: line.serve.name,
        station: line.serve.station,
        unitPrice: line.serve.price,
        quantity: line.quantity,
      })),
    ),
  });

  // Every ticket served serves its round (EPIC-03/D5).
  await tx.round.updateMany({
    where: {
      id: {
        in: rounds.filter(({ round }) => round.status === "served").map(({ round }) => round.id),
      },
    },
    data: { status: "served", version: { increment: 1 } },
  });

  added.adjustments += (
    await tx.adjustment.createMany({
      data: bills.flatMap((bill) =>
        bill.adjustments.map((adjustment) => ({
          id: adjustment.id,
          billId: bill.id,
          roundItemId: adjustment.roundItemId,
          kind: adjustment.kind,
          value: adjustment.value,
          amount: adjustment.amount,
          reason: adjustment.reason,
          status: "applied" as const,
          requestedById: bill.owner.id,
          requestedAt: adjustment.requestedAt,
          decidedById: adjustment.decidedById,
          decidedAt: adjustment.decidedAt,
        })),
      ),
    })
  ).count;

  const parts = bills.flatMap((bill) => bill.parts.map((part) => ({ bill, part })));
  added.parts += (
    await tx.billPart.createMany({
      data: parts.map(({ bill, part }) => ({
        id: part.id,
        billId: bill.id,
        index: part.index,
        mode: part.mode,
        amountDue: part.amountDue,
        status: "paid" as const,
        paidAt: part.paidAt,
        version: 1,
      })),
    })
  ).count;

  added.charges += (
    await tx.gatewayCharge.createMany({
      data: parts.flatMap(({ part }) =>
        part.charges.map((charge) => ({
          ...charge,
          provider: "simulated" as const,
          billPartId: part.id,
        })),
      ),
    })
  ).count;

  added.payments += (
    await tx.payment.createMany({
      data: parts.flatMap(({ part }) =>
        part.payments.map((payment) => ({
          ...payment,
          billPartId: part.id,
          businessDayId: plan.id,
        })),
      ),
    })
  ).count;

  await tx.ticketCounter.createMany({
    data: plan.counters.map((counter) => ({
      businessDayId: plan.id,
      ...counter,
    })),
  });

  added.dayTotals += (
    await tx.dayMethodTotal.createMany({
      data: plan.totals.map((total) => ({ businessDayId: plan.id, ...total })),
    })
  ).count;

  await tx.businessDay.update({
    where: { id: plan.id },
    data: {
      status: "closed",
      closedAt: plan.closedAt,
      closedById: plan.cashier.id,
      expectedCash: plan.expectedCash,
      countedCash: plan.countedCash,
      cashDifference: plan.countedCash - plan.expectedCash,
      closeNote: plan.closeNote,
    },
  });
}
