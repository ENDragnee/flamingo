import type { Metadata } from "next";
import { PlaceholderScreen } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Audit log" };

/** Placeholder until the audit log screen (FEATURE-0105) is built. */
export default function Page() {
  return <PlaceholderScreen path="/admin/audit" task="Built with the audit log (FEATURE-0105)." />;
}
