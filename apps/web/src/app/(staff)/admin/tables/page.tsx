import type { Metadata } from "next";
import { PlaceholderScreen, ScreenGuard } from "@/features/staff-shell";
import { TablesAdmin } from "@/features/tables";
import { API_MOCKS } from "@/shared/pending-api/request";

export const metadata: Metadata = { title: "Tables" };

/**
 * Sections and tables for admin (FEATURE-0208, task 8.2). Their API is not
 * built yet (FEATURE-0206, FEATURE-0207), so without sample data it stays a
 * placeholder.
 */
export default function Page() {
  if (!API_MOCKS) {
    return <PlaceholderScreen path="/admin/tables" task="Built in FEATURE-0208 (task 8.2)." />;
  }
  return (
    <ScreenGuard path="/admin/tables">
      <TablesAdmin />
    </ScreenGuard>
  );
}
