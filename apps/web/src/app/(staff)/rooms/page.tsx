import type { Metadata } from "next";
import { RoomBoardScreen } from "@/features/front-desk";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Room board" };

/** The inn's rooms today, for front desk and admin (FEATURE-0608). */
export default function Page() {
  return (
    <ScreenGuard path="/rooms">
      <RoomBoardScreen />
    </ScreenGuard>
  );
}
