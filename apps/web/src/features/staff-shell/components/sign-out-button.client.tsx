"use client";

import { Button } from "@waldo/ui/components/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { authClient } from "@/shared/auth-client";
import { ScreenIcon } from "./screen-icon";

export const SIGN_OUT_FAILED = "Couldn't sign out. Try again.";

/**
 * Ends the session through Better Auth, then goes to the sign-in screen. If
 * the session could not be ended, the page stays and says so, rather than
 * showing the sign-in screen while still signed in.
 */
export function SignOutButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  return (
    <>
      {failed && (
        <span role="alert" className="text-sm font-semibold text-destructive">
          {SIGN_OUT_FAILED}
        </span>
      )}
      <Button
        variant="ghost"
        size="sm"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setFailed(false);
            const result = await authClient.signOut().catch(() => null);
            if (!result || result.error) {
              setFailed(true);
              return;
            }
            router.replace("/sign-in");
            router.refresh();
          })
        }
      >
        <ScreenIcon name="sign-out" className="size-[18px]" />
        <span className="max-[859px]:sr-only">Sign out</span>
      </Button>
    </>
  );
}
