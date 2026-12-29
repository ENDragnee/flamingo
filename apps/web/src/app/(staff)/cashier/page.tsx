import type { Metadata } from "next";
import { BusinessDay } from "@/features/business-day";
import { SoldOutSection } from "@/features/menu";
import { BeingBuilt, ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Approvals" };

/**
 * The cashier's screen: the business day (FEATURE-0302, task 2.5) and the
 * sold-out list (FEATURE-0208, task 8.3). The approvals between them come
 * with FEATURE-0304 (task 4.5).
 */
export default function Page() {
  return (
    <ScreenGuard path="/cashier">
      <BusinessDay />
      <BeingBuilt path="/cashier" note="Built in FEATURE-0304 (task 4.5)." />
      <SoldOutSection />
    </ScreenGuard>
  );
}
