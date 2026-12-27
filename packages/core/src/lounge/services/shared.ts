import type { AuditJson } from "@waldo/audit";
import type { AuditAction, ReservationView } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import type { Ctx, DomainError } from "../../context";
import { toReservationView } from "../domain/view";
import type { ReservationRow } from "../repositories/reservations";

/**
 * What every lounge use case shares (EPIC-05/D11 to D14). Each feature's use
 * cases are in a file of their own beside this one.
 */

/** The permissions of D12. Each use case checks its own; `lounge` off refuses all of them. */
export const VIEW = "lounge.reservation.view";
export const BOOK = "lounge.reservation.book";
export const SEAT = "lounge.reservation.seat";
export const CONTACT = "lounge.reservation.contact";
export const MANAGE_SETTINGS = "lounge.settings.manage";

export const RESERVATION_NOT_FOUND: DomainError = {
  code: "not_found",
  message: "No such reservation",
};

/** The reservation as this actor may see it: the phone only with `lounge.reservation.contact` (D11). */
export function reservationViewFor(ctx: Ctx, row: ReservationRow): ReservationView {
  return toReservationView(row, {
    now: ctx.clock.now(),
    showPhone: ctx.access.can(ctx.actor, CONTACT),
  });
}

/**
 * `reservation.changed` on `lounge` and `floor` (D13), added inside the
 * write's transaction on its success path, so a rollback sends nothing.
 */
export function reservationChanged(ctx: Pick<Ctx, "events">, id: string): void {
  const event = { type: "reservation.changed", id } as const;
  ctx.events.add("lounge", event);
  ctx.events.add("floor", event);
}

/**
 * A reservation's audit entry (D14), in the change's transaction
 * (ARCH-006 §7). The label is the guest's name, as the audit screen lists it.
 */
export function recordReservation(
  ctx: Ctx,
  tx: Tx,
  action: Extract<AuditAction, `reservation.${string}`>,
  reservation: { id: string; guestName: string },
  before: AuditJson | null,
  after: AuditJson | null,
): Promise<void> {
  return ctx.audit.inTransaction(tx, {
    action,
    target: { type: "reservation", id: reservation.id, label: reservation.guestName },
    actor: { id: ctx.actor.id, label: ctx.actor.name },
    before,
    after,
    request: ctx.request,
  });
}
