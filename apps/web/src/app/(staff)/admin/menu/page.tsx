import type { Metadata } from "next";
import { PlaceholderScreen } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Menu" };

/** Placeholder until FEATURE-0208 (task 8.1). */
export default function Page() {
  return <PlaceholderScreen path="/admin/menu" task="Built in FEATURE-0208 (task 8.1)." />;
}
