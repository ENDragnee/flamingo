import { env } from "@/env";
import { getStaff } from "@/server/staff";
import { Requests } from "./requests.client";

/** The website's requests, for the signed-in person. */
export async function RequestsScreen() {
  const staff = await getStaff();
  if (!staff) return null;
  return (
    <Requests
      key={staff.id}
      staffId={staff.id}
      // The inn may be off for them while the requests are not (EPIC-08/D15).
      opensBookings={staff.screens.includes("/bookings")}
      timeZone={env.VENUE_TIME_ZONE}
    />
  );
}
