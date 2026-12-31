import type { Metadata } from "next";
import { ReportsScreen } from "@/features/reports";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Reports" };

/** Revenue, tips and money received over a range of dates, for admin (FEATURE-0708, task 8.1). */
export default function Page() {
  return (
    <ScreenGuard path="/admin/reports">
      <ReportsScreen />
    </ScreenGuard>
  );
}
