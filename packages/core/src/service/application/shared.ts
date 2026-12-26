import type { RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import { Prisma } from "@waldo/db";
import type { Ctx, DomainError } from "../../context";

export const OPEN_BILL = "service.bill.open";
export const OPEN_TAB = "service.bill.open-tab";
export const SEND = "service.round.send";
export const APPROVE = "service.round.approve";
export const ADVANCE = "service.ticket.advance";
export const SERVE = "service.ticket.serve";

export const BILL_NOT_FOUND: DomainError = { code: "not_found", message: "No such bill" };
export const TABLE_NOT_FOUND: DomainError = { code: "not_found", message: "No such table" };
export const NOT_OWNER: DomainError = {
  code: "forbidden",
  message: "Only the bill's owner can do this",
};
export const DAY_NOT_OPEN: DomainError = {
  code: "conflict",
  message: "The day has not been opened yet. Ask the cashier.",
  details: { reason: "day_not_open" },
};
export const BILL_CLOSED: DomainError = { code: "conflict", message: "This bill is closed" };

/**
 * True when `error` is a unique violation (`P2002`) of the index named
 * `index`. Only named indexes are mapped (design.md, "Risks"): any other
 * database error stays a 500. Prisma puts the name in `meta` in a shape that
 * differs between engines, so all of it is searched.
 */
export function isUniqueViolationOf(error: unknown, index: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    (JSON.stringify(error.meta ?? {}).includes(index) || error.message.includes(index))
  );
}

/**
 * The signals of one write (EPIC-03/D9). Add them inside its transaction:
 * they are sent once it commits, and never when it rolls back or the use
 * case refuses (`withTx` in `@waldo/db`). The same signal is added once per
 * topic.
 */
export function signals(ctx: Pick<Ctx, "events">) {
  const added = new Set<string>();
  return {
    add(topics: readonly RealtimeTopic[], event: RealtimeEvent) {
      for (const topic of topics) {
        const key = `${topic} ${event.type} ${event.id}`;
        if (added.has(key)) continue;
        added.add(key);
        ctx.events.add(topic, event);
      }
    },
  };
}
