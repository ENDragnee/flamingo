import type { Metadata } from "next";
import { PlaceholderScreen } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Approvals" };

/** Placeholder until FEATURE-0304 (task 4.5). */
export default function Page() {
  return <PlaceholderScreen path="/cashier" task="Built in FEATURE-0304 (task 4.5)." />;
}
