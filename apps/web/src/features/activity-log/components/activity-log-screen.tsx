import { env } from "@/env";
import { getStaff } from "@/server/staff";
import { ActivityLog } from "./activity-log.client";

/** The activity log, with its dates and times on the venue's clock. */
export async function ActivityLogScreen() {
  const staff = await getStaff();
  if (!staff) return null;
  return <ActivityLog key={staff.id} staffId={staff.id} timeZone={env.VENUE_TIME_ZONE} />;
}
