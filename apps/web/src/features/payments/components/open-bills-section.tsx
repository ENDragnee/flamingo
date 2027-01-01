import { env } from "@/env";
import { getStaff } from "@/server/staff";
import { OpenBills } from "./open-bills.client";

/**
 * The open bills on the cashier's screen, to take payment on. Nothing at all
 * for someone who may not see them or not take payment on any bill.
 */
export async function OpenBillsSection() {
  const staff = await getStaff();
  return staff?.paysOpenBills ? (
    <OpenBills chargesRooms={staff.chargesRooms} timeZone={env.VENUE_TIME_ZONE} />
  ) : null;
}
