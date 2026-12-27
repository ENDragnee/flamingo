import type { LoungeSettingsView, UpdateLoungeSettings } from "@waldo/contracts";
import { ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { withTx } from "../../transaction";
import { ensureVenueSettings, updateDefaultMinutes } from "../repositories/default-length";
import { loungeSettings, type LoungeSettingsRow } from "../repositories/settings";
import { BOOK, MANAGE_SETTINGS } from "./shared";

/** The default reservation length (FEATURE-0502; EPIC-05/D4). */

const view = (row: LoungeSettingsRow): LoungeSettingsView => ({
  reservationDefaultMinutes: row.reservationDefaultMinutes,
  version: row.version,
});

/**
 * `GET /lounge/settings`: the default length the booking form starts with,
 * for staff who book (`lounge.reservation.book`) and for admin
 * (`lounge.settings.manage`).
 */
export async function getLoungeSettings(ctx: Ctx): Promise<LoungeSettingsView> {
  if (!ctx.access.can(ctx.actor, BOOK)) ctx.access.assert(ctx.actor, MANAGE_SETTINGS);
  return view(await loungeSettings(ctx.db));
}

/**
 * `PATCH /lounge/settings` (D4, `lounge.settings.manage`): the default
 * length of new bookings, 30 to 720 minutes in steps of 15, with the
 * version read (a stale one is `record_changed`). Existing bookings keep
 * their stored end. Audited as `settings.lounge-changed`; it sends no
 * signal, because the form reads it when it opens (D13).
 */
export async function updateLoungeSettings(
  ctx: Ctx,
  input: UpdateLoungeSettings,
): Promise<Result<LoungeSettingsView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_SETTINGS);
  return withTx(ctx.db, async (tx): Promise<Result<LoungeSettingsView, DomainError>> => {
    await ensureVenueSettings(tx);
    const before = await loungeSettings(tx);
    const updated = await updateDefaultMinutes(tx, input.version, input.reservationDefaultMinutes);
    if (!updated.ok) return updated;
    const after = await loungeSettings(tx);
    await ctx.audit.inTransaction(tx, {
      action: "settings.lounge-changed",
      target: { type: "settings", id: "lounge", label: "Lounge settings" },
      actor: { id: ctx.actor.id, label: ctx.actor.name },
      before: { reservationDefaultMinutes: before.reservationDefaultMinutes },
      after: { reservationDefaultMinutes: after.reservationDefaultMinutes },
      request: ctx.request,
    });
    return ok(view(after));
  });
}
