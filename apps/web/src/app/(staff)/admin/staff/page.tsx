import type { Metadata } from "next";
import { PlaceholderScreen } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Staff" };

/** Placeholder until FEATURE-0104 (task 4.7). */
export default function Page() {
  return <PlaceholderScreen path="/admin/staff" task="Built in FEATURE-0104 (task 4.7)." />;
}
