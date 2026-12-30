import type { Metadata } from "next";
import { PlaceholderScreen } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Reports" };

/** Revenue, tips and exceptions over a range of dates; built in FEATURE-0708. */
export default function Page() {
  return <PlaceholderScreen path="/admin/reports" task="Built in FEATURE-0708 (reports)." />;
}
