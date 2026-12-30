import type { Metadata } from "next";
import { ClosedDayScreen } from "@/features/business-day";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Closed day" };

/** One closed day's record, read-only (FEATURE-0406, task 6.4). */
export default function Page({ params }: PageProps<"/cashier/days/[id]">) {
  return (
    <ScreenGuard path="/cashier">
      <ClosedDayScreen params={params} />
    </ScreenGuard>
  );
}
