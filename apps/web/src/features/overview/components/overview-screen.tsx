import { env } from "@/env";
import { getStaff } from "@/server/staff";
import { Overview } from "./overview.client";

/** The Overview, with its times on the venue's clock and only the links this person can open. */
export async function OverviewScreen() {
  const staff = await getStaff();
  if (!staff) return null;
  return (
    <Overview
      key={staff.id}
      staffId={staff.id}
      timeZone={env.VENUE_TIME_ZONE}
      reviewsPayments={staff.screens.includes("/admin/payments")}
      approvesDiscounts={staff.approvesDiscounts}
    />
  );
}
