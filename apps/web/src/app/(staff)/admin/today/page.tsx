import type { Metadata } from "next";
import { LatestActivity } from "@/features/activity-log";
import { OverviewScreen } from "@/features/overview";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Overview" };

/**
 * Where admin lands: the day's money, the bar, the kitchen and the inn now, and
 * what needs them (FEATURE-0707, task 7.1), with the activity log's latest.
 */
export default function Page() {
  return (
    <ScreenGuard path="/admin/today">
      <OverviewScreen />
      <LatestActivity />
    </ScreenGuard>
  );
}
