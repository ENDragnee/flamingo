"use client";

import type { StaffMember } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useStaffActions } from "../hooks/use-staff-admin";
import { temporaryPasswordProblem, type RoleOption } from "../view-models/staff-admin";
import {
  ADMIN_BUTTON_CLASSES,
  Field,
  invalid,
  RoleSelect,
  TemporaryPasswordInput,
} from "./fields.client";

interface StaffPanelProps {
  member: StaffMember;
  roles: readonly RoleOption[];
  /** The signed-in admin's own account. */
  self: boolean;
  onClose: () => void;
}

/**
 * Everything admin can do to one account, each in its own form with its own
 * refusal: edit the name and role, set a temporary password, deactivate or
 * reactivate. One's own account offers only the edit. The server's rules
 * (own account, last active admin) refuse whatever reaches them; the panel
 * shows their words as sent.
 */
export function StaffPanel({ member, roles, self, onClose }: StaffPanelProps) {
  const id = useId();
  const actions = useStaffActions(member);

  return (
    <section
      aria-label={`Manage ${member.name}`}
      className="flex flex-col gap-5 rounded-lg border bg-card p-5"
    >
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold">{member.name}</h2>
          <p className="truncate text-muted-foreground">{member.email}</p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </header>
      <EditForm id={`${id}-edit`} member={member} roles={roles} actions={actions.edit} />
      {self ? (
        // The staff-access spec: admin is offered no deactivate on their own
        // row; the `own-account` rule refuses it, and a reset, on the server too.
        <Part title="Your account">
          <p className="text-sm text-muted-foreground">
            You can&apos;t deactivate your own account or reset its password here. Change your
            password from the change-password screen.
          </p>
        </Part>
      ) : (
        <>
          <ResetPasswordForm id={`${id}-reset`} member={member} actions={actions.resetPassword} />
          {/* Keyed by status, so a finished deactivation leaves no confirmation behind. */}
          <AccessForm key={member.status} member={member} actions={actions.access} />
        </>
      )}
    </section>
  );
}

type Actions = ReturnType<typeof useStaffActions>;

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3 border-t pt-4">
      <legend className="float-left mb-1 font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

function Outcome({ done, refusal }: { done: string | null; refusal: string | null }) {
  return (
    <>
      <output className="text-sm font-semibold text-ready">{done}</output>
      <p role="alert" className="text-sm font-medium text-destructive">
        {refusal}
      </p>
    </>
  );
}

function EditForm({
  id,
  member,
  roles,
  actions,
}: {
  id: string;
  member: StaffMember;
  roles: readonly RoleOption[];
  actions: Actions["edit"];
}) {
  const [name, setName] = useState(member.name);
  const [role, setRole] = useState(member.role.key);
  const fields = actions.refusal?.fields ?? {};
  const changed = name.trim() !== member.name || role !== member.role.key;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    actions.run(name, role);
  };

  return (
    <form noValidate onSubmit={submit}>
      <Part title="Details">
        <Field id={`${id}-name`} label="Full name" error={fields["name"]}>
          <Input
            id={`${id}-name`}
            autoComplete="off"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              actions.clear();
            }}
            {...invalid(`${id}-name`, fields["name"])}
          />
        </Field>
        <Field id={`${id}-role`} label="Role" error={fields["role"]}>
          <RoleSelect
            id={`${id}-role`}
            roles={roles}
            value={role}
            error={fields["role"]}
            onChange={(next) => {
              setRole(next);
              actions.clear();
            }}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            disabled={actions.pending || !changed}
            className={ADMIN_BUTTON_CLASSES}
          >
            {actions.pending ? "Saving…" : "Save changes"}
          </Button>
          <Outcome
            done={actions.done && !changed ? "Saved" : null}
            refusal={actions.refusal?.message ?? null}
          />
        </div>
      </Part>
    </form>
  );
}

function ResetPasswordForm({
  id,
  member,
  actions,
}: {
  id: string;
  member: StaffMember;
  actions: Actions["resetPassword"];
}) {
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const error = problem ?? actions.refusal?.fields["temporaryPassword"];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = temporaryPasswordProblem(password);
    setProblem(found);
    if (found) return;
    actions.run(password);
  };

  return (
    <form noValidate onSubmit={submit}>
      <Part title="Password">
        <p className="text-sm text-muted-foreground">
          Sets a temporary password and signs them out on every device. They must change it at next
          sign-in.
        </p>
        <Field id={`${id}-password`} label="Temporary password" error={error}>
          <TemporaryPasswordInput
            id={`${id}-password`}
            value={password}
            error={error}
            onChange={(next) => {
              setPassword(next);
              setProblem(null);
              actions.clear();
            }}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="outline" disabled={actions.pending} className="min-h-11">
            {actions.pending ? "Resetting…" : "Reset password"}
          </Button>
          <Outcome
            done={
              actions.done ? `Password reset. ${member.name} must change it at next sign-in.` : null
            }
            refusal={actions.refusal?.message ?? null}
          />
        </div>
      </Part>
    </form>
  );
}

function AccessForm({ member, actions }: { member: StaffMember; actions: Actions["access"] }) {
  const [confirming, setConfirming] = useState(false);
  const active = member.status === "active";

  return (
    <Part title="Access">
      <p className="text-sm text-muted-foreground">
        {active
          ? "Deactivating signs them out at once. They can't sign in until reactivated."
          : "Deactivated: this account can't sign in."}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {active && !confirming && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11 border-destructive text-destructive"
            onClick={() => {
              actions.clear();
              setConfirming(true);
            }}
          >
            Deactivate
          </Button>
        )}
        {active && confirming && (
          <>
            <Button
              type="button"
              disabled={actions.pending}
              className="min-h-11 bg-destructive text-on-tone hover:bg-destructive hover:brightness-110"
              onClick={() => actions.run()}
            >
              {actions.pending ? "Deactivating…" : `Deactivate ${member.name}`}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
          </>
        )}
        {!active && (
          <Button
            type="button"
            disabled={actions.pending}
            className={ADMIN_BUTTON_CLASSES}
            onClick={() => {
              setConfirming(false);
              actions.run();
            }}
          >
            {actions.pending ? "Reactivating…" : "Reactivate"}
          </Button>
        )}
        <Outcome done={null} refusal={actions.refusal?.message ?? null} />
      </div>
    </Part>
  );
}
