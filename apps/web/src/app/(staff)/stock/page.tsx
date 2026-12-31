import type { Metadata } from "next";
import { PlaceholderScreen } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Stock" };

/** The bar's and the kitchen's stock, for each station and admin (EPIC-09/D22). Built in FEATURE-0908. */
export default function Page() {
  return <PlaceholderScreen path="/stock" task="Built in FEATURE-0908 (task 8.1)." />;
}
