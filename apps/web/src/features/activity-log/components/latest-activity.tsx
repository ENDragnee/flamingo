import { env } from "@/env";
import { getStaff } from "@/server/staff";
import { LatestEntries } from "./latest-entries.client";

/**
 * The log's latest entries on the Overview. Nothing at all, and nothing asked
 * for, for someone who may not open the log.
 */
export async function LatestActivity() {
  const staff = await getStaff();
  if (!staff?.screens.includes("/admin/audit")) return null;
  return <LatestEntries key={staff.id} staffId={staff.id} timeZone={env.VENUE_TIME_ZONE} />;
}
