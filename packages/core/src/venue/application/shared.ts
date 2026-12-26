import type { AuditJson } from "@waldo/audit";
import type { AuditAction, AuditEntityType } from "@waldo/contracts";
import { Prisma, type Tx } from "@waldo/db";
import type { Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";

/** Every venue write needs this; reads of the admin screens too. */
export const MANAGE = "venue.table.manage";

/**
 * True when `error` is the unique violation of the index named `index`.
 * Only named indexes are mapped (design.md, "Risks"): any other database
 * error stays a 500.
 */
export function isUniqueViolationOf(error: unknown, index: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
    return false;
  }
  const cause = (error.meta?.driverAdapterError as { cause?: { constraint?: { index?: string } } })
    ?.cause;
  return cause?.constraint?.index === index;
}

/**
 * Tells the table board and the cashier that a section or table changed.
 * Called inside the write's transaction, as its last step: the signal is
 * sent once it commits, so no screen refetches a change that then rolled
 * back. A refusal changed nothing and sends nothing.
 */
export function signalled<T>(
  ctx: Ctx,
  result: Result<T, DomainError>,
  id: (value: T) => string,
): Result<T, DomainError> {
  if (!result.ok) return result;
  const event = { type: "venue.changed", id: id(result.value) } as const;
  ctx.events.add("floor", event);
  ctx.events.add("cashier", event);
  return result;
}

/** The audit entry for one change, in the change's transaction (DEC-0027). */
export function record(
  ctx: Ctx,
  tx: Tx,
  action: AuditAction,
  target: { type: AuditEntityType; id?: string; label?: string },
  before: AuditJson | null,
  after: AuditJson | null,
): Promise<void> {
  return ctx.audit.inTransaction(tx, {
    action,
    target,
    actor: { id: ctx.actor.id, label: ctx.actor.name },
    before,
    after,
    request: ctx.request,
  });
}
