import type { Metadata } from "next";
import { RoleEditorScreen } from "@/features/roles";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "New role" };

/** Creating a role (FEATURE-0109, task 9.5). */
export default function Page() {
  return (
    <ScreenGuard path="/admin/roles">
      <RoleEditorScreen />
    </ScreenGuard>
  );
}
