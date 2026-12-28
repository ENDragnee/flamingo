import type { Metadata } from "next";
import { MenuAdmin } from "@/features/menu";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Menu" };

/** The menu for admin (FEATURE-0208, task 8.1), on `/api/v1/menu`. */
export default function Page() {
  return (
    <ScreenGuard path="/admin/menu">
      <MenuAdmin />
    </ScreenGuard>
  );
}
