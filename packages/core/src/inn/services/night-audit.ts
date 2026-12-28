import type { Ctx } from "../../context";
import { openDayOf } from "../../settings";
import { withTx } from "../../transaction";
import { postDueNights } from "../repositories/nights";
import { lockBooking } from "../repositories/records";
import { staysWithNightsDue, tryLockNightAudit } from "../repositories/stays";
import { folioChanged, innDayOf } from "./shared";

/** What the job touches: no actor, so no permission, audit entry or request. */
export type NightAuditCtx = Pick<Ctx, "db" | "clock" | "events">;

/**
 * The `night-audit` job, every hour (EPIC-06/D12). Under its advisory lock
 * it lists the checked-in stays with a due night not yet posted, so a run
 * that overlaps another's listing does nothing (`ran: false`). Then it posts
 * each stay's nights in a short transaction of its own, after locking the
 * booking as check-out does: a stay checked out meanwhile is skipped, and a
 * night two runs reach is posted once (`(folioId, nightDate)`). Its lines
 * have no poster. It runs whatever the `inn` flag says, because the stays
 * exist (D22).
 */
export async function nightAudit(ctx: NightAuditCtx): Promise<Record<string, unknown>> {
  const listed = await withTx(ctx.db, async (tx) => {
    if (!(await tryLockNightAudit(tx))) return null;
    const { day } = await innDayOf(ctx, tx);
    return { day, stays: await staysWithNightsDue(tx, day.currentNight) };
  });
  if (listed === null) return { ran: false };

  let nights = 0;
  let folios = 0;
  for (const stay of listed.stays) {
    const added = await withTx(ctx.db, async (tx) => {
      const booking = await lockBooking(tx, stay.bookingId);
      if (booking?.status !== "checked_in" || booking.folio?.status !== "open") return 0;
      const day = await openDayOf(tx);
      const count = await postDueNights(tx, stay, {
        currentNight: listed.day.currentNight,
        postedById: null,
        businessDayId: day?.id ?? null,
      });
      if (count > 0) folioChanged(ctx, stay.folioId);
      return count;
    });
    nights += added;
    if (added > 0) folios += 1;
  }
  return {
    ran: true,
    currentNight: listed.day.currentNight,
    stays: listed.stays.length,
    folios,
    nights,
  };
}
