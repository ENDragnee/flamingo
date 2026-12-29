import type { Metadata } from "next";
import { ScreenGuard } from "@/features/staff-shell";
import { TablesAdmin } from "@/features/tables";

export const metadata: Metadata = { title: "Tables" };

/** Sections, tables and their waiters for admin (FEATURE-0208, task 8.2), on `/api/v1/venue`. */
export default function Page() {
  return (
    <ScreenGuard path="/admin/tables">
      <TablesAdmin />
    </ScreenGuard>
  );
}
