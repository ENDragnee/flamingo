import { Brand } from "@/shared/brand";
import { ThemeToggle } from "@/shared/theme-toggle.client";
import { SignInArt } from "./sign-in-art";
import { SignInForm } from "./sign-in-form.client";

/**
 * The staff sign-in screen, laid out as the v3 prototype: a brand panel beside
 * the form on wide screens. On a phone, the whole panel is hidden. The form
 * column shows its own brand before the sign-in fields.
 */
export function SignInScreen() {
  return (
    <main className="grid min-h-dvh min-[860px]:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <section
        aria-label="Flamingo"
        className="hidden flex-col gap-5 bg-art-ground p-[clamp(24px,5vw,60px)] min-[860px]:flex"
      >
        <Brand />
        <SignInArt className="my-1.5 w-full max-w-[540px]" />
        <p className="max-w-[15ch] text-[clamp(32px,4.2vw,48px)] leading-[1.1] font-extrabold text-balance">
          Rooms, tables and the bar on one desk
        </p>
        <p className="max-w-[48ch] text-[1.03rem] text-muted-foreground">
          Front desk, housekeeping, waiters, cashier, bar, kitchen and admin each see their own
          screens, and changes appear on every other device within seconds.
        </p>
      </section>

      <section className="relative flex flex-col bg-card p-[clamp(24px,5vw,60px)] min-[860px]:justify-center">
        <ThemeToggle className="absolute top-4 right-4" />
        <div className="mx-auto flex w-full max-w-[480px] flex-col">
          <Brand className="mb-8 min-[860px]:hidden" />
          <h1 className="mb-1.5 text-[1.875rem] font-bold">Staff sign in</h1>
          <p className="mb-5 text-muted-foreground">
            Staff do the work on their own screens. Admin oversees, assigns and sets things up.
          </p>
          <SignInForm />
          <p className="mt-5 text-sm text-muted-foreground">
            Forgot your password? Ask an admin to set a new one.
          </p>
        </div>
      </section>
    </main>
  );
}
