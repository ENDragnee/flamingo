import type { Metadata } from "next";
import { PlaceholderScreen } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Requests" };

/** The website's booking requests, for front desk and admin (EPIC-08/D22). Built in FEATURE-0810. */
export default function Page() {
  return <PlaceholderScreen path="/requests" task="Built in FEATURE-0810 (task 10.1)." />;
}
