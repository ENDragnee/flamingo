import type { Metadata } from "next";
import { MenuAdmin } from "@/features/menu";
import { PlaceholderScreen, ScreenGuard } from "@/features/staff-shell";
import { API_MOCKS } from "@/shared/pending-api/request";

export const metadata: Metadata = { title: "Menu" };

/**
 * The menu for admin (FEATURE-0208, task 8.1). Its API is not built yet
 * (FEATURE-0201 to 0204), so without sample data it stays a placeholder.
 */
export default function Page() {
  if (!API_MOCKS) {
    return <PlaceholderScreen path="/admin/menu" task="Built in FEATURE-0208 (task 8.1)." />;
  }
  return (
    <ScreenGuard path="/admin/menu">
      <MenuAdmin />
    </ScreenGuard>
  );
}
