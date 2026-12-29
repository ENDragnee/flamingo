import type { Metadata } from "next";
import { SoldOutSection } from "@/features/menu";
import { PlaceholderScreen } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Approvals" };

/** The sold-out list (FEATURE-0208, task 8.3); approvals come with FEATURE-0304 (task 4.5). */
export default function Page() {
  return (
    <PlaceholderScreen path="/cashier" task="Built in FEATURE-0304 (task 4.5).">
      <SoldOutSection />
    </PlaceholderScreen>
  );
}
