import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { BeingBuilt } from "@/features/staff-shell";
import { requireStaff } from "@/server/staff";
import { firstScreen } from "@/shared/staff-navigation";

export const metadata: Metadata = { title: "Bill" };

/** Placeholder until FEATURE-0306 (task 6.4), so opening a bill leads somewhere. */
export default function Page() {
  return (
    <Suspense fallback={null}>
      <Placeholder />
    </Suspense>
  );
}

/**
 * For whoever opens bills on the floor or tabs at the bar: `ScreenGuard` on
 * `/floor` would refuse bartenders. It holds no data, so this reads only the
 * session; the bill screen needs a permission check of its own.
 */
async function Placeholder() {
  const { screens, opensTabs } = await requireStaff();
  if (!opensTabs && !screens.includes("/floor")) redirect(firstScreen(screens));
  return <BeingBuilt path="/floor" note="Bills are built in FEATURE-0306 (task 6.4)." />;
}
