import type { Metadata } from "next";
import { PlaceholderScreen } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Guest page" };

/** The public site's facts, for admin (EPIC-08/D17, D22). Built in FEATURE-0811. */
export default function Page() {
  return <PlaceholderScreen path="/admin/site" task="Built in FEATURE-0811 (task 11.1)." />;
}
