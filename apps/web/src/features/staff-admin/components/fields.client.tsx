"use client";

import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Label } from "@waldo/ui/components/label";
import type { ReactNode } from "react";
import { suggestPassword, type RoleOption } from "../view-models/staff-admin";

export const SELECT_CLASSES =
  "min-h-11 w-full rounded-md border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive";

/** The admin screens' main button, in admin's colour as the v3 prototype. */
export const ADMIN_BUTTON_CLASSES =
  "min-h-11 bg-role-admin text-on-tone hover:bg-role-admin hover:brightness-110";

interface FieldProps {
  id: string;
  label: string;
  /** The server's or the form's message for this field. */
  error?: string | undefined;
  children: ReactNode;
}

/** A label, its control and the message under it; the control is named by `id`. */
export function Field({ id, label, error, children }: FieldProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** `aria-invalid` and `aria-describedby` for a control whose field shows `error`. */
export function invalid(id: string, error: string | undefined) {
  return error ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {};
}

interface RoleSelectProps {
  id: string;
  roles: readonly RoleOption[];
  value: string;
  error?: string | undefined;
  onChange: (role: string) => void;
}

/** One role, picked from the venue's roles. */
export function RoleSelect({ id, roles, value, error, onChange }: RoleSelectProps) {
  return (
    <select
      id={id}
      className={SELECT_CLASSES}
      value={value}
      required
      onChange={(event) => onChange(event.target.value)}
      {...invalid(id, error)}
    >
      <option value="">Choose a role…</option>
      {roles.map((role) => (
        <option key={role.key} value={role.key}>
          {role.name}
        </option>
      ))}
    </select>
  );
}

interface TemporaryPasswordProps {
  id: string;
  value: string;
  error?: string | undefined;
  onChange: (password: string) => void;
}

/**
 * The temporary password, shown as typed so admin can pass it on, with a
 * button that suggests one. The staff member must change it at next sign-in.
 */
export function TemporaryPasswordInput({ id, value, error, onChange }: TemporaryPasswordProps) {
  return (
    <div className="flex gap-2">
      <Input
        id={id}
        type="text"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        {...invalid(id, error)}
      />
      <Button
        type="button"
        variant="outline"
        className="min-h-11 shrink-0"
        onClick={() => onChange(suggestPassword())}
      >
        Suggest
      </Button>
    </div>
  );
}
