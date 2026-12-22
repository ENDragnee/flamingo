"use client";

import type { StaffMember } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { cn } from "@waldo/ui/lib/utils";
import { useState } from "react";
import { useStaffAdmin } from "../hooks/use-staff-admin";
import { initials, type RoleOption } from "../view-models/staff-admin";
import { AddStaffForm } from "./add-staff-form.client";
import { StaffPanel } from "./staff-panel.client";

/**
 * The admin staff screen (FEATURE-0104, task 4.7), laid out as the v3
 * prototype's: "Add staff" above the list, and the chosen account's forms
 * beside it at desktop width.
 */
export function StaffAdmin({ selfId }: { selfId: string | null }) {
  const { staff, error, roles } = useStaffAdmin();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = staff?.find((member) => member.id === selectedId);

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the staff list. Reload the page to try again.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <AddStaffForm roles={roles} />
      <div
        className={cn(
          "grid items-start gap-4",
          selected && "min-[1100px]:grid-cols-[minmax(0,1fr)_22rem]",
        )}
      >
        {staff ? (
          <StaffTable
            staff={staff}
            selfId={selfId}
            selectedId={selected?.id ?? null}
            onSelect={setSelectedId}
          />
        ) : (
          <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />
        )}
        {selected && (
          <StaffPanel
            key={selected.id}
            member={selected}
            roles={withRoleOf(roles, selected)}
            self={selected.id === selfId}
            onClose={() => setSelectedId(null)}
          />
        )}
      </div>
    </div>
  );
}

/** The picker's roles, plus the account's own when the list lacks it (a role since deleted). */
function withRoleOf(roles: readonly RoleOption[], member: StaffMember): RoleOption[] {
  return roles.some((role) => role.key === member.role.key)
    ? [...roles]
    : [...roles, { key: member.role.key, name: member.role.name }];
}

interface StaffTableProps {
  staff: readonly StaffMember[];
  selfId: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

function StaffTable({ staff, selfId, selectedId, onSelect }: StaffTableProps) {
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table aria-label="Staff" className="w-full border-collapse text-[0.95rem]">
        <thead>
          <tr className="border-b text-left text-sm text-muted-foreground">
            <th scope="col" className="px-4 py-3 font-semibold">
              Name and email
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Role
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Status
            </th>
            <th scope="col" className="px-4 py-3">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {staff.map((member) => {
            const active = member.status === "active";
            const selected = member.id === selectedId;
            return (
              <tr
                key={member.id}
                className={cn("border-b last:border-b-0", selected && "bg-role-admin-soft")}
              >
                <th scope="row" className="px-4 py-2.5 text-left align-middle font-normal">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "float-left mt-0.5 mr-2.5 grid size-8 place-items-center rounded-full text-xs font-bold",
                      active
                        ? "bg-role-admin-soft text-role-admin"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {initials(member.name)}
                  </span>
                  <b className="block overflow-hidden break-words">
                    {member.name}
                    {member.id === selfId && (
                      <span className="font-normal text-muted-foreground"> (you)</span>
                    )}
                  </b>
                  <span className="block overflow-hidden text-sm break-all text-muted-foreground">
                    {member.email}
                  </span>
                </th>
                <td className="px-4 py-2.5">{member.role.name}</td>
                <td className="px-4 py-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone={active ? "ready" : "trouble"}>
                      {active ? "Active" : "Deactivated"}
                    </Badge>
                    {member.mustChangePassword && <Badge tone="waiting">Temporary password</Badge>}
                  </div>
                </td>
                <td className="px-4 py-2.5 text-right">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Manage ${member.name}`}
                    aria-pressed={selected}
                    onClick={() => onSelect(member.id)}
                  >
                    Manage
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
