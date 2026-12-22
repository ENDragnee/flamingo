import type { Metadata } from "next";
import { RoleEditorScreen } from "@/features/roles";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Edit role" };

/**
 * Editing one role (FEATURE-0109, task 9.5), at `/admin/roles/edit?key=…`.
 * A query rather than a `[key]` segment keeps the path static, so the staff
 * frame around it prerenders (Cache Components).
 */
export default function Page() {
  return (
    <ScreenGuard path="/admin/roles">
      <RoleEditorScreen />
    </ScreenGuard>
  );
}
