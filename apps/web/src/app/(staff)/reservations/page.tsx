import type { Metadata } from "next";
import { ReservationsScreen } from "@/features/reservations";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Reservations" };

/** The lounge's reservations, for front desk, waiters and admin (FEATURE-0505). */
export default function Page() {
  return (
    <ScreenGuard path="/reservations">
      <ReservationsScreen />
    </ScreenGuard>
  );
}
