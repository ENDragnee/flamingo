"use client";

import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { cn } from "@waldo/ui/lib/utils";
import { useState } from "react";
import { SETUP_BUTTON_CLASSES } from "@/shared/panel-form.client";
import type { VenueTable } from "@/shared/pending-api/venue";
import { useVenue } from "../hooks/use-tables-admin";
import { plural, sectionGroups, tableStatus, type SectionGroup } from "../view-models/tables-admin";
import { SectionPanel } from "./section-panel.client";
import { AddTablePanel, EditTablePanel } from "./table-panel.client";

/**
 * Admin's tables screen (FEATURE-0208, task 8.2), after v4's: every table
 * under its section, with the forms beside the list. Choosing waiters and
 * "Share evenly" come next.
 */
export function TablesAdmin() {
  const { venue, error } = useVenue();
  /** What is open beside the list: a table by id, `new` or `sections`. */
  const [open, setOpen] = useState<string | null>(null);

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the tables. Reload the page to try again.
      </p>
    );
  }
  if (!venue) {
    return <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />;
  }

  const groups = sectionGroups(venue.sections, venue.tables);
  const sections = groups.map(({ section }) => section);
  const editing = venue.tables.find(({ id }) => id === open);
  const seats = venue.tables.reduce((total, table) => total + table.seats, 0);
  const close = () => setOpen(null);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-muted-foreground">
          {plural(venue.tables.length, "table")}, {plural(seats, "seat")}
        </p>
        <div className="flex gap-2 min-[640px]:ml-auto">
          <Button type="button" variant="outline" onClick={() => setOpen("sections")}>
            Sections
          </Button>
          <Button type="button" className={SETUP_BUTTON_CLASSES} onClick={() => setOpen("new")}>
            Add table
          </Button>
        </div>
      </div>
      <div
        className={cn(
          "grid items-start gap-4",
          (editing || open === "new" || open === "sections") &&
            "min-[1100px]:grid-cols-[minmax(0,1fr)_23rem]",
        )}
      >
        {groups.length > 0 ? (
          <TableList groups={groups} openId={open} onEdit={setOpen} />
        ) : (
          <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
            No sections yet. Add one, then its tables.
          </p>
        )}
        {open === "new" && <AddTablePanel sections={sections} onClose={close} />}
        {open === "sections" && <SectionPanel groups={groups} onClose={close} />}
        {editing && (
          <EditTablePanel key={editing.id} table={editing} sections={sections} onClose={close} />
        )}
      </div>
    </div>
  );
}

interface TableListProps {
  groups: readonly SectionGroup[];
  openId: string | null;
  onEdit: (id: string) => void;
}

/** Its columns follow the list's own width, which the open form narrows. */
function TableList({ groups, openId, onEdit }: TableListProps) {
  return (
    <div className="@container overflow-x-auto rounded-lg border bg-card">
      <table aria-label="Tables" className="w-full border-collapse text-[0.95rem]">
        <thead>
          <tr className="border-b text-left text-sm text-muted-foreground">
            <th scope="col" className="px-4 py-3 font-semibold">
              Table
            </th>
            <th scope="col" className="hidden px-4 py-3 font-semibold @min-[480px]:table-cell">
              Seats
            </th>
            <th scope="col" className="px-2 py-3 font-semibold @min-[480px]:px-4">
              Now
            </th>
            <th scope="col" className="hidden px-4 py-3 font-semibold @min-[480px]:table-cell">
              Waiter
            </th>
            <th scope="col" className="py-3 pr-3">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        {groups.map(({ section, tables }) => (
          <tbody key={section.id} className="border-b last:border-b-0">
            <tr className="bg-secondary">
              <th scope="rowgroup" colSpan={5} className="px-4 py-2 text-left font-bold">
                {section.name}{" "}
                <span className="text-sm font-normal text-muted-foreground">
                  {tables.length > 0 ? plural(tables.length, "table") : "No tables yet"}
                </span>
              </th>
            </tr>
            {tables.map((table) => (
              <TableRow
                key={table.id}
                table={table}
                open={table.id === openId}
                onEdit={() => onEdit(table.id)}
              />
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

interface TableRowProps {
  table: VenueTable;
  open: boolean;
  onEdit: () => void;
}

function TableRow({ table, open, onEdit }: TableRowProps) {
  const status = tableStatus(table);
  const waiter = table.waiter?.name ?? <span className="text-muted-foreground">Unassigned</span>;
  return (
    <tr className={cn("border-t", open && "bg-role-stock-soft")}>
      <th scope="row" className="px-4 py-2.5 text-left font-normal">
        <b>{table.label}</b>
        {/* A narrow list has no room for these columns. */}
        <span className="block text-sm text-muted-foreground @min-[480px]:hidden">
          {plural(table.seats, "seat")} · {waiter}
        </span>
      </th>
      <td className="hidden px-4 py-2.5 tabular-nums @min-[480px]:table-cell">{table.seats}</td>
      <td className="px-2 py-2.5 @min-[480px]:px-4">
        <Badge tone={status.tone}>{status.label}</Badge>
      </td>
      <td className="hidden px-4 py-2.5 @min-[480px]:table-cell">{waiter}</td>
      <td className="py-2.5 pr-3 text-right">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Edit ${table.label}`}
          aria-pressed={open}
          onClick={onEdit}
        >
          Edit
        </Button>
      </td>
    </tr>
  );
}
