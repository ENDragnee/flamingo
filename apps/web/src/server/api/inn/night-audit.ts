import { nightAudit as runNightAudit } from "@waldo/core/inn";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { eventCollector } from "@/server/realtime";

/**
 * The `night-audit` job (FEATURE-0604, EPIC-06/D12), run every hour by
 * `/api/cron/night-audit`: it posts the due nights of every checked-in stay.
 * `platform.ts` registers it. It has no actor, so its nights have no poster.
 */
export const nightAudit: (() => Promise<Record<string, unknown>>) | undefined = () =>
  runNightAudit({ db, clock, events: eventCollector() });
