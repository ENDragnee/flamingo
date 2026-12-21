"use client";

import { Button } from "@waldo/ui/components/button";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { authClient } from "@/shared/auth-client";
import { ScreenIcon } from "./screen-icon";

/** Ends the session through Better Auth, then goes to the sign-in screen. */
export function SignOutButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await authClient.signOut();
          router.replace("/sign-in");
          router.refresh();
        })
      }
    >
      <ScreenIcon name="sign-out" className="size-[18px]" />
      <span className="max-[859px]:sr-only">Sign out</span>
    </Button>
  );
}
