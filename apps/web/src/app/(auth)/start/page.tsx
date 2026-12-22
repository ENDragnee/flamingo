import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireStaff } from "@/server/staff";
import { firstScreen } from "@/shared/staff-navigation";

/**
 * Where sign-in goes: on to the role's first screen (EPIC-01/D4). The server
 * picks it, because which screens a role opens is in the database.
 */
export default function StartPage() {
  return (
    <Suspense fallback={null}>
      <ToFirstScreen />
    </Suspense>
  );
}

async function ToFirstScreen() {
  const { screens } = await requireStaff();
  return redirect(firstScreen(screens));
}
