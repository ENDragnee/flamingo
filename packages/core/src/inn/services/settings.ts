import type { InnSettingsView, UpdateInnSettings } from "@waldo/contracts";
import { ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { withTx } from "../../transaction";
import { ensureVenueSettings, updateInnTimes } from "../repositories/rooms";
import { innSettings, type InnSettingsRow } from "../repositories/settings";
import { CLEAN_ROOMS, MANAGE_BOOKINGS, MANAGE_INN_SETTINGS, recordInn, VIEW_ROOMS } from "./shared";

/** The inn's check-in and check-out times (FEATURE-0602; EPIC-06/D3, D6). */

const view = (row: InnSettingsRow): InnSettingsView => ({
  checkInTime: row.checkInTime,
  checkOutTime: row.checkOutTime,
  timezone: row.timezone,
  version: row.version,
});

/** Who reads the times: the board, the booking form and housekeeping show them (D6). */
const READERS = [VIEW_ROOMS, MANAGE_BOOKINGS, CLEAN_ROOMS] as const;

/**
 * `GET /inn/settings`, for holders of `inn.room.view`, `inn.booking.manage`,
 * `inn.room.clean` or `inn.settings.manage`. With no settings row yet it
 * answers the defaults, 14:00 and 11:00 (spec "Default times").
 */
export async function getInnSettings(ctx: Ctx): Promise<Result<InnSettingsView, DomainError>> {
  if (!READERS.some((key) => ctx.access.can(ctx.actor, key))) {
    ctx.access.assert(ctx.actor, MANAGE_INN_SETTINGS);
  }
  return ok(view(await innSettings(ctx.db)));
}

/**
 * `PATCH /inn/settings` (`inn.settings.manage`): both times, with the
 * version read (a stale one is `record_changed`). A new check-out time
 * turns the night from then on; nights already posted stay (D6). Audited
 * as `settings.inn-changed`; it sends no signal, because screens read the
 * times when they open (D23).
 */
export async function updateInnSettings(
  ctx: Ctx,
  input: UpdateInnSettings,
): Promise<Result<InnSettingsView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_INN_SETTINGS);
  return withTx(ctx.db, async (tx): Promise<Result<InnSettingsView, DomainError>> => {
    await ensureVenueSettings(tx);
    const before = await innSettings(tx);
    const updated = await updateInnTimes(tx, input.version, {
      checkInTime: input.checkInTime,
      checkOutTime: input.checkOutTime,
    });
    if (!updated.ok) return updated;
    const after = await innSettings(tx);
    await recordInn(
      ctx,
      tx,
      "settings.inn-changed",
      { type: "settings", id: "inn", label: "Inn settings" },
      { checkInTime: before.checkInTime, checkOutTime: before.checkOutTime },
      { checkInTime: after.checkInTime, checkOutTime: after.checkOutTime },
    );
    return ok(view(after));
  });
}
