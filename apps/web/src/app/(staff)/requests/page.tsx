import type { Metadata } from "next";
import { RequestBookingForm } from "@/features/front-desk";
import { RequestsScreen } from "@/features/requests";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Requests" };

/**
 * The website's booking requests, for front desk and admin (FEATURE-0810).
 * "Make booking" is front desk's own form, handed over here because the
 * slices do not import each other (ARCH-002 §2).
 */
export default function Page() {
  return (
    <ScreenGuard path="/requests">
      <RequestsScreen BookingForm={RequestBookingForm} />
    </ScreenGuard>
  );
}
