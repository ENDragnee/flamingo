import type { Metadata } from "next";
import { ActivityLogScreen } from "@/features/activity-log";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Activity log" };

/** Who did what, and when, for admin (FEATURE-0709, task 9.1), on `/api/v1/audit`. */
export default function Page() {
  return (
    <ScreenGuard path="/admin/audit">
      <ActivityLogScreen />
    </ScreenGuard>
  );
}
