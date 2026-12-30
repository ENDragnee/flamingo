import type { Metadata } from "next";
import { RoomsAdmin } from "@/features/rooms-admin";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Rooms and rates" };

/** Room types, rooms and the inn's times for admin (FEATURE-0602, task 2.6), on `/api/v1/inn`. */
export default function Page() {
  return (
    <ScreenGuard path="/admin/rooms">
      <RoomsAdmin />
    </ScreenGuard>
  );
}
