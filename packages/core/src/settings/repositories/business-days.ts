import type { DayMethodTotalView } from "@waldo/contracts";
import { conditionalUpdate, Prisma, type Db, type RecordChanged, type Tx } from "@waldo/db";
import { newId, type Result } from "@waldo/shared";

/** The venue's zone when `VenueSettings` has no row yet (its column default). */
const DEFAULT_TIME_ZONE = "Africa/Addis_Ababa";

export const DAY_SELECT = {
  id: true,
  number: true,
  businessDate: true,
  status: true,
  openingFloat: true,
  openedAt: true,
  openedBy: { select: { id: true, name: true } },
} as const satisfies Prisma.BusinessDaySelect;
export type DayRow = Prisma.BusinessDayGetPayload<{ select: typeof DAY_SELECT }>;

const CLOSED_DAY_SELECT = {
  ...DAY_SELECT,
  closedAt: true,
  closedBy: { select: { id: true, name: true } },
  expectedCash: true,
  countedCash: true,
  cashDifference: true,
  closeNote: true,
  methodTotals: { select: { method: true, amount: true, tips: true, count: true } },
} as const satisfies Prisma.BusinessDaySelect;
export type ClosedDayRow = Prisma.BusinessDayGetPayload<{ select: typeof CLOSED_DAY_SELECT }>;

/** The open day, or `null`. */
export function findOpenDay(db: Db | Tx): Promise<DayRow | null> {
  return db.businessDay.findFirst({ where: { status: "open" }, select: DAY_SELECT });
}

/** The open day's id, for the use cases that need one (a bill needs a day). */
export async function openDayOf(db: Db | Tx): Promise<{ id: string } | null> {
  return db.businessDay.findFirst({ where: { status: "open" }, select: { id: true } });
}

/** The venue's time zone. */
export async function timeZoneOf(tx: Tx): Promise<string> {
  const settings = await tx.venueSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  });
  return settings?.timezone ?? DEFAULT_TIME_ZONE;
}

export function insertDay(
  tx: Tx,
  day: { businessDate: Date; openingFloat: number; openedAt: Date; openedById: string },
): Promise<DayRow> {
  return tx.businessDay.create({ data: { id: newId(), ...day }, select: DAY_SELECT });
}

/** Whether `error` is the database refusing a second open day (`business_day_one_open`). */
export function isSecondOpenDay(error: unknown): boolean {
  const index = "business_day_one_open";
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    (JSON.stringify(error.meta ?? {}).includes(index) || error.message.includes(index))
  );
}

/** Locks the day's row for the rest of the transaction and reads its status and float. */
export async function lockDay(
  tx: Tx,
  id: string,
): Promise<{ status: string; openingFloat: number } | undefined> {
  const [row] = await tx.$queryRaw<{ status: string; openingFloat: number }[]>`
      SELECT status::text AS status, "openingFloat" FROM "BusinessDay"
      WHERE id = ${id}::uuid FOR UPDATE`;
  return row;
}

/** The payments a day's takings count: overpayments left out (ARCH-009 §6). */
export function countedPayments(db: Db | Tx, dayId: string) {
  return db.payment.findMany({
    where: { businessDayId: dayId, isOverpayment: false },
    select: { method: true, amount: true, tip: true },
  });
}

/** Writes one `DayMethodTotal` per method, one after the other. */
export async function insertMethodTotals(
  tx: Tx,
  dayId: string,
  totals: readonly DayMethodTotalView[],
): Promise<void> {
  for (const total of totals) {
    await tx.dayMethodTotal.create({
      data: {
        businessDayId: dayId,
        method: total.method,
        amount: total.amount,
        tips: total.tips,
        count: total.count,
      },
    });
  }
}

/** Closes the day while it is still open; `RECORD_CHANGED` when it no longer is. */
export async function markClosed(
  tx: Tx,
  id: string,
  close: {
    closedAt: Date;
    closedById: string;
    expectedCash: number;
    countedCash: number;
    cashDifference: number;
    closeNote: string | null;
  },
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.businessDay, {
    where: { id, status: "open" },
    data: { status: "closed", ...close },
  });
}

/** Whether a closed day with this id exists. */
export async function isClosedDay(db: Db | Tx, id: string): Promise<boolean> {
  const day = await db.businessDay.findFirst({
    where: { id, status: "closed" },
    select: { id: true },
  });
  return day !== null;
}

export function readClosedDay(db: Db | Tx, id: string): Promise<ClosedDayRow> {
  return db.businessDay.findUniqueOrThrow({ where: { id }, select: CLOSED_DAY_SELECT });
}

/**
 * Closed days, newest first, `take` of them after the day numbered `before`.
 * Read one row more than the page to know whether another follows.
 */
export function closedDayPage(db: Db | Tx, page: { before?: number | undefined; take: number }) {
  return db.businessDay.findMany({
    where: {
      status: "closed",
      ...(page.before !== undefined && { number: { lt: page.before } }),
    },
    select: {
      id: true,
      number: true,
      businessDate: true,
      closedAt: true,
      closedBy: { select: { id: true, name: true } },
      expectedCash: true,
      countedCash: true,
      cashDifference: true,
    },
    orderBy: { number: "desc" },
    take: page.take,
  });
}
