import type { Metadata } from "next";
import { FloorScreen } from "@/features/floor";
import { SeatReservation } from "@/features/reservations";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Floor" };

/**
 * The waiter's screen: guest calls, the table board and the open tabs
 * (FEATURE-0306). "Seat" on a reserved table is the Reservations list's own
 * (FEATURE-0506), handed over here because the slices do not import each
 * other (ARCH-002 §2).
 */
export default function Page() {
  return (
    <ScreenGuard path="/floor">
      <FloorScreen Seat={SeatReservation} />
    </ScreenGuard>
  );
}
