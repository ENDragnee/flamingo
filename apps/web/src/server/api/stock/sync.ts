import { syncStock } from "@waldo/core/stock";
import { audit } from "@/server/audit";
import { appCache } from "@/server/cache";
import { db } from "@/server/db";
import { venueFlag } from "@/server/feature-flags";
import { eventCollector } from "@/server/realtime";

/**
 * The `stock-sync` job (FEATURE-0907, EPIC-09/D19), run every minute by
 * `/api/cron/stock-sync` with `venueFlag("stock")` and a context without an
 * actor: its audit entries name "Stock". `platform.ts` registers it.
 */
export const stockSync: (() => Promise<Record<string, unknown>>) | undefined = () =>
  syncStock({
    db,
    events: eventCollector(),
    cache: appCache,
    audit,
    stockTracking: () => venueFlag("stock"),
  });
