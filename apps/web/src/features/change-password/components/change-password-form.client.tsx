"use client";

import { Button } from "@waldo/ui/components/button";
import { Label } from "@waldo/ui/components/label";
import { PasswordInput } from "@waldo/ui/components/password-input";
import { STAFF_PASSWORD_MIN_LENGTH } from "@waldo/contracts";
import { useChangePassword } from "../hooks/use-change-password";

/**
 * Current password, new password and the new one again. The fields keep what
 * was typed after a refusal, and one message, read out as an alert, says what
 * went wrong.
 */
export function ChangePasswordForm() {
  const form = useChangePassword();
  const invalid = form.error !== null;
  const errorId = invalid ? "change-password-error" : undefined;

  return (
    <form action={form.formAction} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="current-password">Current password</Label>
        <PasswordInput
          id="current-password"
          name="currentPassword"
          autoComplete="current-password"
          required
          value={form.currentPassword}
          onChange={(event) => form.setCurrentPassword(event.target.value)}
          aria-invalid={invalid || undefined}
          aria-describedby={errorId}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-password">New password</Label>
        <PasswordInput
          id="new-password"
          name="newPassword"
          autoComplete="new-password"
          required
          value={form.newPassword}
          onChange={(event) => form.setNewPassword(event.target.value)}
          aria-invalid={invalid || undefined}
          aria-describedby={errorId ? `new-password-hint ${errorId}` : "new-password-hint"}
        />
        <p id="new-password-hint" className="text-sm text-muted-foreground">
          At least {STAFF_PASSWORD_MIN_LENGTH} characters, not the one you use now.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="confirm-password">Confirm new password</Label>
        <PasswordInput
          id="confirm-password"
          name="confirmPassword"
          autoComplete="new-password"
          required
          value={form.confirmPassword}
          onChange={(event) => form.setConfirmPassword(event.target.value)}
          aria-invalid={invalid || undefined}
          aria-describedby={errorId}
        />
      </div>
      <p
        id="change-password-error"
        role="alert"
        className="min-h-[1.375rem] text-sm font-medium text-destructive"
      >
        {form.error}
      </p>
      <Button
        type="submit"
        disabled={form.pending}
        className="min-h-12 w-full bg-role-front-desk text-on-tone hover:bg-role-front-desk hover:brightness-110"
      >
        {form.pending ? "Changing password…" : "Change password"}
      </Button>
    </form>
  );
}
