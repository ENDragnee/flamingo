"use client";

import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Label } from "@waldo/ui/components/label";
import { PasswordInput } from "@waldo/ui/components/password-input";
import { useSignIn } from "../hooks/use-sign-in";

/**
 * The email and password form. Both fields keep what was typed after a failed
 * attempt, and one message, read out as an alert, says what went wrong.
 */
export function SignInForm() {
  const { email, setEmail, password, setPassword, error, formAction, pending } = useSignIn();
  const invalid = error !== null;
  const describedBy = invalid ? "sign-in-error" : undefined;

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="password">Password</Label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
        />
      </div>
      <p
        id="sign-in-error"
        role="alert"
        className="min-h-[1.375rem] text-sm font-medium text-destructive"
      >
        {error}
      </p>
      <Button
        type="submit"
        disabled={pending}
        className="min-h-12 w-full bg-role-front-desk text-on-tone hover:bg-role-front-desk hover:brightness-110"
      >
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
