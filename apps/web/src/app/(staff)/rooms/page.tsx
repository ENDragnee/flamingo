import type { Metadata } from "next";
import { PlaceholderScreen } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Room board" };

/** Placeholder until EPIC-06 (inn stays). */
export default function Page() {
  return <PlaceholderScreen path="/rooms" task="Built in EPIC-06 (inn stays)." />;
}
