import type { Tx } from "@waldo/db";
import type { Ctx, DomainError } from "../../context";
import { PAYMENT_LOCK_TEXT, type PaymentLockReason } from "../domain/lock";

export const TAKE = "billing.payment.take";
export const TAKE_ANY = "billing.payment.take-any";

export const BILL_NOT_FOUND: DomainError = { code: "not_found", message: "No such bill" };
export const PART_NOT_FOUND: DomainError = { code: "not_found", message: "No such part" };
export const NOT_OWNER: DomainError = {
  code: "forbidden",
  message: "Only the bill's owner or the cashier can take payment on this bill",
  details: { reason: "not_owner" },
};
export const CHARGE_PENDING: DomainError = {
  code: "conflict",
  message: "A charge is waiting for the guest on this part. Cancel it first",
  details: { reason: "charge_pending" },
};
export const PART_PAID: DomainError = {
  code: "record_changed",
  message: "This part was already paid",
};

/** The `conflict` a locked bill answers with (EPIC-04/D2). */
export function locked(reason: PaymentLockReason): DomainError {
  return { code: "conflict", message: PAYMENT_LOCK_TEXT[reason], details: { reason } };
}

/**
 * Checks the actor may take payment at all (EPIC-04/D1) and answers whether
 * they may on any bill (`billing.payment.take-any`, the cashier and admin)
 * or only on their own (`billing.payment.take`).
 */
export function assertTaker(ctx: Ctx): { any: boolean } {
  if (ctx.access.can(ctx.actor, TAKE_ANY)) return { any: true };
  ctx.access.assert(ctx.actor, TAKE);
  return { any: false };
}

/** The row rule: the bill's owner, or anyone holding `take-any`. */
export function mayTake(ctx: Ctx, taker: { any: boolean }, bill: { ownerId: string }): boolean {
  return taker.any || bill.ownerId === ctx.actor.id;
}

export interface LockedBill {
  id: string;
  ownerId: string;
  status: "open" | "paid" | "voided";
  businessDayId: string;
}

/**
 * Locks the bill's row for the rest of the transaction (EPIC-04/D2), so a
 * round sent, a part paid or a split made on one bill run one at a time.
 * Taking it again in the same transaction is harmless.
 */
export async function lockBill(tx: Tx, id: string): Promise<LockedBill | undefined> {
  const [bill] = await tx.$queryRaw<LockedBill[]>`
    SELECT id::text AS id, "ownerId"::text AS "ownerId", status::text AS status,
           "businessDayId"::text AS "businessDayId"
    FROM "Bill" WHERE id = ${id}::uuid FOR UPDATE`;
  return bill;
}

/** `bill.changed` on `floor` and `cashier` (EPIC-04/D14), added inside the write's transaction. */
export function billChanged(ctx: Pick<Ctx, "events">, id: string): void {
  const event = { type: "bill.changed", id } as const;
  ctx.events.add("floor", event);
  ctx.events.add("cashier", event);
}

/**
 * The active accounts whose role holds `permission`: admin holds every one
 * (`"*"`, no rows stored), other roles through their grants. For the
 * notifications that go to whoever may act (EPIC-04/D5, D9).
 */
export async function holdersOf(tx: Tx, permission: string): Promise<{ id: string }[]> {
  return tx.user.findMany({
    where: {
      banned: false,
      OR: [{ role: "admin" }, { roleRecord: { permissions: { some: { permission } } } }],
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });
}
