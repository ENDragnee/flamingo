import type { Metadata } from "next";
import { PlaceholderScreen } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Tables" };

/** Placeholder until FEATURE-0208 (task 8.2). */
export default function Page() {
  return <PlaceholderScreen path="/admin/tables" task="Built in FEATURE-0208 (task 8.2)." />;
}
