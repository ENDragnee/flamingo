import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { requireCurrentStaff } from "@/server/current-staff";
import { firstScreenFor, screensForRole } from "@/shared/staff-navigation";

/**
 * Shows `children` only to a role whose navigation holds the screen at
 * `path`; anyone else goes to their own first screen.
 *
 * STAND-IN for `requirePermission()` (EPIC-01/D3, task 3.6), which refuses on
 * the server by permission. This one only keeps a typed URL from showing a
 * screen the sidebar hides.
 */
export function ScreenGuard({ path, children }: { path: string; children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Guarded path={path}>{children}</Guarded>
    </Suspense>
  );
}

async function Guarded({ path, children }: { path: string; children: ReactNode }) {
  const staff = await requireCurrentStaff();
  if (!screensForRole(staff.role).some((screen) => screen.path === path)) {
    redirect(firstScreenFor(staff.role));
  }
  return children;
}
