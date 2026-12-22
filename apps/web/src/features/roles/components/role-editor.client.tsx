"use client";

import type { Role } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Label } from "@waldo/ui/components/label";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { useRoleEditor, useRoles } from "../hooks/use-roles";
import {
  moduleGroups,
  pickScope,
  staleGrants,
  togglePermission,
  type PermissionChoice,
  type RoleForm,
} from "../view-models/roles";

const ADMIN_BUTTON = "min-h-11 bg-role-admin text-on-tone hover:bg-role-admin hover:brightness-110";
const GROUPS = moduleGroups();

/**
 * The create and edit role screen (FEATURE-0109, task 9.5), at
 * `/admin/roles/new` and `/admin/roles/edit?key={key}`. Admin holds every permission
 * and is not edited here (the `admin-role` rule).
 */
export function RoleEditorScreen() {
  const key = useSearchParams().get("key");
  const { roles, error } = useRoles();
  const role = key ? roles?.find((candidate) => candidate.key === key) : undefined;

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the roles. Reload the page to try again.
      </p>
    );
  }
  if (key && !roles) {
    return <div aria-hidden="true" className="h-96 animate-pulse rounded-lg bg-secondary" />;
  }
  if (key && !role) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border bg-card p-5">
        <p className="font-medium">There is no role {key}. It may have been deleted.</p>
        <BackLink />
      </div>
    );
  }
  if (role?.grantsAll) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border bg-card p-5">
        <h2 className="text-lg font-bold">{role.name}</h2>
        <p>
          {role.name} holds every permission, including ones added later, and can&apos;t be edited
          or deleted, so the venue always has someone who can manage it.
        </p>
        <BackLink />
      </div>
    );
  }
  return <RoleEditor key={role?.key ?? "new"} role={role} />;
}

function BackLink() {
  return (
    <Link
      href="/admin/roles"
      className="font-semibold text-role-admin underline-offset-4 hover:underline"
    >
      Back to roles
    </Link>
  );
}

function RoleEditor({ role }: { role: Role | undefined }) {
  const id = useId();
  const editor = useRoleEditor(role);
  const { form, change } = editor;
  const stale = role ? staleGrants(role) : [];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    editor.save();
  };

  return (
    <div className="flex flex-col gap-4">
      <BackLink />
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <section aria-label="Role" className="flex flex-col gap-3 rounded-lg border bg-card p-5">
          <div className="flex max-w-md flex-col gap-1.5">
            <Label htmlFor={`${id}-name`}>Role name</Label>
            <Input
              id={`${id}-name`}
              autoComplete="off"
              value={form.name}
              onChange={(event) => change({ ...form, name: event.target.value })}
              aria-invalid={editor.fields["name"] ? true : undefined}
              aria-describedby={editor.fields["name"] ? `${id}-name-error` : undefined}
            />
            {editor.fields["name"] && (
              <p id={`${id}-name-error`} className="text-sm font-medium text-destructive">
                {editor.fields["name"]}
              </p>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {role
              ? `Key ${role.key}${role.system ? ", a system role" : ""}. The key never changes. ${role.staffCount} staff hold this role.`
              : "The key is made from the name when the role is created, and never changes."}
          </p>
        </section>

        {GROUPS.map((group) => (
          <fieldset
            key={group.module}
            className="flex flex-col gap-2 rounded-lg border bg-card p-5"
          >
            <legend className="float-left mb-2 flex w-full items-center gap-2 text-lg font-bold">
              {group.name}
              <Badge tone={group.flag ? "brand" : "neutral"}>
                {group.flag ? "Switchable module" : "Always on"}
              </Badge>
            </legend>
            {group.permissions.map((permission) => (
              <PermissionRow
                key={permission.key}
                permission={permission}
                form={form}
                onChange={change}
              />
            ))}
          </fieldset>
        ))}

        {stale.length > 0 && (
          <section
            aria-label="Stale permissions"
            className="flex flex-col gap-2 rounded-lg border border-waiting bg-waiting-soft p-5"
          >
            <h2 className="text-lg font-bold text-waiting">No longer in the catalog</h2>
            <p>
              These grants name a permission or scope the code no longer declares. They open
              nothing, and saving removes them.
            </p>
            <ul className="flex flex-col gap-1">
              {stale.map(({ permission, scope }) => (
                <li key={`${permission}:${scope ?? ""}`} className="font-mono text-sm">
                  {permission}
                  {scope ? ` (${scope})` : ""} <Badge tone="waiting">Stale</Badge>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={editor.saving} className={ADMIN_BUTTON}>
            {editor.saving ? "Saving…" : role ? "Save role" : "Create role"}
          </Button>
          <output className="text-sm font-semibold text-ready">
            {editor.saved ? "Saved" : null}
          </output>
          <p role="alert" className="text-sm font-medium text-destructive">
            {editor.problem}
            {editor.fields["permissions"] ? ` ${editor.fields["permissions"]}` : null}
          </p>
        </div>
      </form>

      {role && <DeleteRole role={role} editor={editor} />}
    </div>
  );
}

function PermissionRow({
  permission,
  form,
  onChange,
}: {
  permission: PermissionChoice;
  form: RoleForm;
  onChange: (form: RoleForm) => void;
}) {
  const grant = form.grants[permission.key];
  const held = grant !== undefined;
  return (
    <div className="flex flex-col gap-1.5 border-t py-2 first-of-type:border-t-0">
      <label className="flex min-h-11 items-center gap-2.5">
        <input
          type="checkbox"
          className="size-5 accent-[var(--role-admin)]"
          checked={held}
          onChange={(event) =>
            onChange(togglePermission(form, permission.key, event.target.checked))
          }
        />
        <span>
          <b className="font-semibold">{permission.name}</b>{" "}
          <span className="text-sm text-muted-foreground">{permission.key}</span>
        </span>
      </label>
      {held && permission.scopes.length > 0 && (
        <fieldset className="ml-8 flex flex-wrap items-center gap-x-4 gap-y-1">
          <legend className="sr-only">Scopes of {permission.name}</legend>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              className="size-5 accent-[var(--role-admin)]"
              checked={grant.all}
              onChange={() => onChange(pickScope(form, permission.key, { all: true }))}
            />
            Every scope
          </label>
          {permission.scopes.map((scope) => (
            <label key={scope} className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="size-5 accent-[var(--role-admin)]"
                checked={!grant.all && grant.scopes.includes(scope)}
                onChange={(event) =>
                  onChange(pickScope(form, permission.key, { scope, held: event.target.checked }))
                }
              />
              Only {scope}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}

function DeleteRole({ role, editor }: { role: Role; editor: ReturnType<typeof useRoleEditor> }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <section aria-label="Delete role" className="flex flex-col gap-3 rounded-lg border bg-card p-5">
      <h2 className="text-lg font-bold">Delete</h2>
      {role.system ? (
        <p className="text-muted-foreground">System roles can&apos;t be deleted.</p>
      ) : (
        <>
          <p className="text-muted-foreground">
            A role can be deleted only while no account holds it. Give its staff another role first.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {confirming ? (
              <>
                <Button
                  type="button"
                  disabled={editor.removing}
                  className="min-h-11 bg-destructive text-on-tone hover:bg-destructive hover:brightness-110"
                  onClick={editor.remove}
                >
                  {editor.removing ? "Deleting…" : `Delete ${role.name}`}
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
            ) : (
              <Button
                type="button"
                variant="outline"
                className="min-h-11 border-destructive text-destructive"
                onClick={() => setConfirming(true)}
              >
                Delete role
              </Button>
            )}
          </div>
        </>
      )}
      <p role="alert" className="text-sm font-medium text-destructive">
        {editor.removeRefusal}
      </p>
    </section>
  );
}
