import type { Metadata } from "next";
import { RolesScreen } from "@/features/roles";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Roles" };

/** The roles list (FEATURE-0109, task 9.5), on `/api/v1/roles`. */
export default function Page() {
  return (
    <ScreenGuard path="/admin/roles">
      <RolesScreen />
    </ScreenGuard>
  );
}
