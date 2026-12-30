import type { Metadata } from "next";
import { BookingsScreen } from "@/features/front-desk";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Bookings" };

/** The inn's bookings, for front desk and admin (FEATURE-0608). */
export default function Page() {
  return (
    <ScreenGuard path="/bookings">
      <BookingsScreen />
    </ScreenGuard>
  );
}
