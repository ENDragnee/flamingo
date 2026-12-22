import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getStaff } from "@/server/staff";
import { Brand } from "@/shared/brand";
import { ThemeToggle } from "@/shared/theme-toggle.client";
import { ChangePasswordForm } from "./change-password-form.client";

/**
 * Changing one's own password, laid out as the form column of the sign-in
 * screen (DEC-0029; v3 has no screen of its own for it). Someone with a
 * temporary password is sent here from every other screen until they choose
 * a new one (FEATURE-0103, task 3.12).
 */
export function ChangePasswordScreen() {
  return (
    <main className="relative flex min-h-dvh flex-col bg-card p-[clamp(24px,5vw,60px)] min-[860px]:justify-center">
      <ThemeToggle className="absolute top-4 right-4" />
      <div className="mx-auto flex w-full max-w-[480px] flex-col">
        <Brand className="mb-8" />
        <h1 className="mb-1.5 text-[1.875rem] font-bold">Choose a new password</h1>
        {/* Only the line about the account reads the session; the form shows at once. */}
        <Suspense fallback={<p className="mb-5 min-h-6" />}>
          <AccountLine />
        </Suspense>
        <ChangePasswordForm />
      </div>
    </main>
  );
}

/** Who is changing their password, and why. A signed-out visit goes to sign-in. */
async function AccountLine() {
  const staff = await getStaff();
  if (!staff) redirect("/sign-in");
  return (
    <p className="mb-5 text-muted-foreground">
      {staff.mustChangePassword
        ? `${staff.name}, your password is temporary. Choose your own to continue.`
        : `Signed in as ${staff.name}.`}
    </p>
  );
}
