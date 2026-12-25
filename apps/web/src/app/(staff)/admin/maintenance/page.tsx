import type { Metadata } from "next";
import { OptionalScreen } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Maintenance" };

/** An optional later screen (DEC-0031). */
export default function Page() {
  return <OptionalScreen path="/admin/maintenance" />;
}
