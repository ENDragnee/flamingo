"use client";

import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState, type FormEvent } from "react";
import { useAddStaff } from "../hooks/use-staff-admin";
import { temporaryPasswordProblem, type RoleOption } from "../view-models/staff-admin";
import {
  ADMIN_BUTTON_CLASSES,
  Field,
  invalid,
  RoleSelect,
  TemporaryPasswordInput,
} from "./fields.client";

const EMPTY = { name: "", email: "", role: "", temporaryPassword: "" };

/**
 * Adds a staff account: name, email, one role and a temporary password,
 * which they must change at first sign-in (EPIC-01 staff-access spec, "Add a
 * staff account"). A taken email or a missing role is shown beside its field.
 */
export function AddStaffForm({ roles }: { roles: readonly RoleOption[] }) {
  const id = useId();
  const headingId = `${id}-heading`;
  const { add, reset, adding, added, refusal } = useAddStaff();
  const [form, setForm] = useState(EMPTY);
  const [problem, setProblem] = useState<string | null>(null);
  const fields = refusal?.fields ?? {};
  const passwordError = problem ?? fields["temporaryPassword"];

  const update = (change: Partial<typeof EMPTY>) => {
    setForm((current) => ({ ...current, ...change }));
    setProblem(null);
    reset();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = temporaryPasswordProblem(form.temporaryPassword);
    setProblem(found);
    if (found) return;
    add({ body: form }, { onSuccess: () => setForm(EMPTY) });
  };

  // The refusal's own words go under the button; a field it names also shows beside that field.
  const formMessage = refusal?.message ?? null;

  return (
    <section aria-labelledby={headingId} className="rounded-lg border bg-card p-5">
      <h2 id={headingId} className="mb-3 text-lg font-bold">
        Add staff
      </h2>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 min-[860px]:grid-cols-2 min-[1200px]:grid-cols-4">
          <Field id={`${id}-name`} label="Full name" error={fields["name"]}>
            <Input
              id={`${id}-name`}
              autoComplete="off"
              value={form.name}
              onChange={(event) => update({ name: event.target.value })}
              {...invalid(`${id}-name`, fields["name"])}
            />
          </Field>
          <Field id={`${id}-email`} label="Email" error={fields["email"]}>
            <Input
              id={`${id}-email`}
              type="email"
              autoComplete="off"
              value={form.email}
              onChange={(event) => update({ email: event.target.value })}
              {...invalid(`${id}-email`, fields["email"])}
            />
          </Field>
          <Field id={`${id}-role`} label="Role" error={fields["role"]}>
            <RoleSelect
              id={`${id}-role`}
              roles={roles}
              value={form.role}
              error={fields["role"]}
              onChange={(role) => update({ role })}
            />
          </Field>
          <Field id={`${id}-password`} label="Temporary password" error={passwordError}>
            <TemporaryPasswordInput
              id={`${id}-password`}
              value={form.temporaryPassword}
              error={passwordError}
              onChange={(temporaryPassword) => update({ temporaryPassword })}
            />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={adding} className={ADMIN_BUTTON_CLASSES}>
            {adding ? "Adding…" : "Add staff"}
          </Button>
          <output className="text-sm font-semibold text-ready">
            {added
              ? `Added ${added.name}. They must change the temporary password at first sign-in.`
              : null}
          </output>
          <p role="alert" className="text-sm font-medium text-destructive">
            {formMessage}
          </p>
        </div>
      </form>
    </section>
  );
}
