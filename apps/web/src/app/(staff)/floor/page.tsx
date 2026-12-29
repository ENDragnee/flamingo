import type { Metadata } from "next";
import { FloorScreen } from "@/features/floor";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Floor" };

/** The waiter's screen: guest calls, the table board and the open tabs (FEATURE-0306). */
export default function Page() {
  return (
    <ScreenGuard path="/floor">
      <FloorScreen />
    </ScreenGuard>
  );
}
