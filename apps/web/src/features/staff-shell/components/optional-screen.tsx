import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireStaff } from "@/server/staff";
import {
  firstScreen,
  optionalScreensFor,
  type OptionalScreenPath,
} from "@/shared/staff-navigation";
import { BeingBuilt } from "./being-built";

/**
 * A v4 screen that no epic plans yet (DEC-0031): the same message as
 * `PlaceholderScreen`. It holds no data and no permission opens it, so it
 * only checks that the role has it in its navigation; a real screen needs a
 * permission and `ScreenGuard`.
 */
export function OptionalScreen({ path }: { path: OptionalScreenPath }) {
  return (
    <Suspense fallback={null}>
      <ForRole path={path} />
    </Suspense>
  );
}

async function ForRole({ path }: { path: OptionalScreenPath }) {
  const { role, screens } = await requireStaff();
  if (!optionalScreensFor(role).some((screen) => screen.path === path)) {
    redirect(firstScreen(screens));
  }
  return <BeingBuilt path={path} note="Not in the first version. It may be added later." />;
}
