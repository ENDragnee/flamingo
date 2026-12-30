import type { Metadata } from "next";
import { Approvals } from "@/features/approvals";
import { BusinessDaySection } from "@/features/business-day";
import { SoldOutSection } from "@/features/menu";
import { OpenBillsSection } from "@/features/payments";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Approvals" };

/**
 * The cashier's screen: the business day (FEATURE-0302, task 2.5) and
 * its close (FEATURE-0406, task 6.4), the rounds waiting for approval (FEATURE-0304, task 4.5), the open bills to take
 * payment on (FEATURE-0402, task 2.8) and the sold-out list (FEATURE-0208,
 * task 8.3).
 */
export default function Page() {
  return (
    <ScreenGuard path="/cashier">
      <BusinessDaySection />
      <Approvals />
      <OpenBillsSection />
      <SoldOutSection />
    </ScreenGuard>
  );
}
