import type { Metadata } from "next";
import { StaffAdminScreen } from "@/features/staff-admin";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Staff" };

/** Staff accounts for admin (FEATURE-0104, task 4.7), on `/api/v1/staff`. */
export default function Page() {
  return (
    <ScreenGuard path="/admin/staff">
      <StaffAdminScreen />
    </ScreenGuard>
  );
}
