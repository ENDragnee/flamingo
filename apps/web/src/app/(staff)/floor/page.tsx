import type { Metadata } from "next";
import { PlaceholderScreen } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Floor" };

/** Placeholder until FEATURE-0306 (task 6.5). */
export default function Page() {
  return <PlaceholderScreen path="/floor" task="Built in FEATURE-0306 (task 6.5)." />;
}
