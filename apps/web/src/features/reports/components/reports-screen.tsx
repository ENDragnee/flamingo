import { env } from "@/env";
import { getStaff } from "@/server/staff";
import { Reports } from "./reports.client";

/**
 * The reports, with "Today" on the venue's calendar. The staff filter's names
 * are the activity log's, so it is only for who may open that.
 */
export async function ReportsScreen() {
  const staff = await getStaff();
  if (!staff) return null;
  return (
    <Reports
      key={staff.id}
      staffId={staff.id}
      timeZone={env.VENUE_TIME_ZONE}
      filtersStaff={staff.screens.includes("/admin/audit")}
    />
  );
}
