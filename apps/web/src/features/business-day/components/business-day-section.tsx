import { getStaff } from "@/server/staff";
import { BusinessDay } from "./business-day.client";

/** The business day on the cashier's screen, with its close for whoever may close it. */
export async function BusinessDaySection() {
  const staff = await getStaff();
  return <BusinessDay canClose={staff?.closesDay ?? false} />;
}
