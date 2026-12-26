import type { BusinessDayView, CurrentDay, OpenDay } from "@waldo/contracts";
import { Prisma, withTx, type Db, type Tx } from "@waldo/db";
import { err, localDateOf, newId, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";

const OPEN = "settings.day.open";
/** Who may ask whether the day is open: whoever opens it or opens bills on it. */
const READERS = [
  OPEN,
  "service.bill.open",
  "service.bill.open-tab",
  "service.round.approve",
] as const;
/** The venue's zone when `VenueSettings` has no row yet (its column default). */
const DEFAULT_TIME_ZONE = "Africa/Addis_Ababa";

const ALREADY_OPEN: DomainError = {
  code: "conflict",
  message: "The day is already open",
  details: { reason: "day_already_open" },
};

const DAY_SELECT = {
  id: true,
  number: true,
  businessDate: true,
  status: true,
  openingFloat: true,
  openedAt: true,
  openedBy: { select: { id: true, name: true } },
} as const satisfies Prisma.BusinessDaySelect;
type DayRow = Prisma.BusinessDayGetPayload<{ select: typeof DAY_SELECT }>;

/**
 * The open business day, or `null` before the cashier opens it (EPIC-03/D2).
 * The cashier's screen offers "Open the day" on `null`; the floor tells the
 * waiter to ask the cashier.
 */
export async function currentDay(ctx: Ctx): Promise<CurrentDay> {
  if (!READERS.some((permission) => ctx.access.can(ctx.actor, permission))) {
    ctx.access.assert(ctx.actor, OPEN);
  }
  const day = await ctx.db.businessDay.findFirst({ where: { status: "open" }, select: DAY_SELECT });
  return day ? dayView(day) : null;
}

/**
 * Opens the business day with the float counted into the drawer, in santim
 * (EPIC-03/D2; `add-bill-payment`'s "Opening float"). Its date is the
 * venue's calendar date now. A second open day is refused by
 * `business_day_one_open`, so two cashiers opening at once get one day.
 * Audited as `day.opened`; the cashier and the floor hear `day.changed`.
 */
export async function openDay(
  ctx: Ctx,
  input: OpenDay,
): Promise<Result<BusinessDayView, DomainError>> {
  ctx.access.assert(ctx.actor, OPEN);
  const now = ctx.clock.now();

  let result: Result<BusinessDayView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<BusinessDayView, DomainError>> => {
      if (await openDayOf(tx)) return err(ALREADY_OPEN);
      const day = await tx.businessDay.create({
        data: {
          id: newId(),
          businessDate: new Date(`${localDateOf(now, await timeZoneOf(tx))}T00:00:00Z`),
          openingFloat: input.openingFloat,
          openedAt: now,
          openedById: ctx.actor.id,
        },
        select: DAY_SELECT,
      });
      const view = dayView(day);
      await ctx.audit.inTransaction(tx, {
        action: "day.opened",
        target: { type: "business-day", id: day.id, label: `Day ${day.number}` },
        actor: { id: ctx.actor.id, label: ctx.actor.name },
        before: null,
        after: { businessDate: view.businessDate, openingFloat: view.openingFloat },
        request: ctx.request,
      });
      return ok(view);
    });
  } catch (error) {
    if (isUniqueViolation(error, "business_day_one_open")) return err(ALREADY_OPEN);
    throw error;
  }

  if (result.ok) {
    const event = { type: "day.changed", id: result.value.id } as const;
    ctx.events.add("cashier", event);
    ctx.events.add("floor", event);
  }
  return result;
}

/** The open day's id, for the use cases that need one (a bill needs a day). */
export async function openDayOf(db: Db | Tx): Promise<{ id: string } | null> {
  return db.businessDay.findFirst({ where: { status: "open" }, select: { id: true } });
}

async function timeZoneOf(tx: Tx): Promise<string> {
  const settings = await tx.venueSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  });
  return settings?.timezone ?? DEFAULT_TIME_ZONE;
}

function dayView(day: DayRow): BusinessDayView {
  return {
    id: day.id,
    number: day.number,
    businessDate: day.businessDate.toISOString().slice(0, 10),
    status: day.status,
    openingFloat: day.openingFloat,
    openedAt: day.openedAt.toISOString(),
    openedBy: day.openedBy,
  };
}

function isUniqueViolation(error: unknown, index: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    (JSON.stringify(error.meta ?? {}).includes(index) || error.message.includes(index))
  );
}
