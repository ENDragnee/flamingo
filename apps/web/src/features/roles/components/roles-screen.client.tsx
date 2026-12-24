"use client";

import { Badge } from "@waldo/ui/components/badge";
import Link from "next/link";
import { useRoles } from "../hooks/use-roles";
import { permissionSummary } from "../view-models/roles";

const LINK_BUTTON =
  "inline-flex min-h-11 items-center rounded-md bg-role-admin px-4 font-semibold text-on-tone hover:brightness-110";

/**
 * The roles list (FEATURE-0109, task 9.5): each role with whether it is a
 * system role, how many staff hold it and how many permissions it has, and a
 * mark when it holds a permission the code no longer declares.
 */
export function RolesScreen() {
  const { roles, error } = useRoles();

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the roles. Reload the page to try again.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground">
          A role is a set of permissions. Staff hold one role each; a change applies on their next
          request.
        </p>
        <Link href="/admin/roles/new" className={LINK_BUTTON}>
          New role
        </Link>
      </div>
      {roles ? (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table aria-label="Roles" className="w-full border-collapse text-[0.95rem]">
            <thead>
              <tr className="border-b text-left text-sm text-muted-foreground">
                <th scope="col" className="px-4 py-3 font-semibold">
                  Role
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Kind
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Staff
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  Permissions
                </th>
              </tr>
            </thead>
            <tbody>
              {roles.map((role) => {
                const stale = role.permissions.some((grant) => grant.stale);
                return (
                  <tr key={role.key} className="border-b last:border-b-0">
                    <th scope="row" className="px-4 py-2.5 text-left font-normal">
                      <Link
                        href={`/admin/roles/edit?key=${encodeURIComponent(role.key)}`}
                        className="font-bold text-role-admin underline-offset-4 hover:underline"
                      >
                        {role.name}
                      </Link>
                      <span className="block text-sm text-muted-foreground">{role.key}</span>
                    </th>
                    <td className="px-4 py-2.5">
                      <Badge tone={role.system ? "neutral" : "brand"}>
                        {role.system ? "System" : "Custom"}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5">{role.staffCount}</td>
                    <td className="px-4 py-2.5">
                      {permissionSummary(role)}
                      {stale && (
                        <Badge tone="waiting" className="ml-2">
                          Stale permissions
                        </Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />
      )}
    </div>
  );
}
