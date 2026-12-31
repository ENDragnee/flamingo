import type { BusinessDayView, CurrentDay, OpenDay } from "@waldo/contracts";
import { err, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { withTx } from "../../transaction";
import { businessDateOf } from "../domain/business-day";
import {
  findOpenDay,
  insertDay,
  isSecondOpenDay,
  openDayOf,
  timeZoneOf,
  type DayRow,
} from "../repositories/business-days";

const OPEN = "settings.day.open";
/**
 * Who may ask whether the day is open: whoever opens it, opens bills or
 * approves rounds on it, or reads the reports, whose presets count from its
 * date (EPIC-07/D3).
 */
const READERS = [
  OPEN,
  "service.bill.open",
  "service.bill.open-tab",
  "service.round.approve",
  "reporting.report.view",
] as const;

const ALREADY_OPEN: DomainError = {
  code: "conflict",
  message: "The day is already open",
  details: { reason: "day_already_open" },
};

/**
 * The open business day, or `null` before the cashier opens it (EPIC-03/D2).
 * The cashier's screen offers "Open the day" on `null`; the floor tells the
 * waiter to ask the cashier.
 */
export async function currentDay(ctx: Ctx): Promise<CurrentDay> {
  if (!READERS.some((permission) => ctx.access.can(ctx.actor, permission))) {
    ctx.access.assert(ctx.actor, OPEN);
  }
  const day = await findOpenDay(ctx.db);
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
      const day = await insertDay(tx, {
        businessDate: businessDateOf(now, await timeZoneOf(tx)),
        openingFloat: input.openingFloat,
        openedAt: now,
        openedById: ctx.actor.id,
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
      const event = { type: "day.changed", id: view.id } as const;
      ctx.events.add("cashier", event);
      ctx.events.add("floor", event);
      return ok(view);
    });
  } catch (error) {
    if (isSecondOpenDay(error)) return err(ALREADY_OPEN);
    throw error;
  }
  return result;
}

export function dayView(day: DayRow): BusinessDayView {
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
