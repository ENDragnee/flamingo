"use client";

import { Badge } from "@waldo/ui/components/badge";
import { Button, buttonVariants } from "@waldo/ui/components/button";
import { cn } from "@waldo/ui/lib/utils";
import Link from "next/link";
import { useLayoutEffect, useState } from "react";
import { SELECT_CLASSES, SETUP_BUTTON_CLASSES } from "@/shared/panel-form.client";
import type { Waiter } from "@/shared/waiters";
import type { DiningTable } from "@waldo/api-client";
import { useAssignWaiter, useVenue, useWaiters } from "../hooks/use-tables-admin";
import { codePath, CODES_PATH } from "../view-models/table-codes";
import {
  plural,
  sectionGroups,
  tableStatus,
  waiterChoices,
  type SectionGroup,
} from "../view-models/tables-admin";
import { SectionPanel } from "./section-panel.client";
import { SharePanel } from "./share-panel.client";
import { AddTablePanel, EditTablePanel } from "./table-panel.client";

/**
 * Admin's tables screen (FEATURE-0208, task 8.2), after v4's: every table
 * under its section with who serves it, and the forms beside the list.
 */
export function TablesAdmin() {
  const { venue, error } = useVenue();
  const { waiters, error: waitersError } = useWaiters();
  /** What is open beside the list: a table by id, `new`, `sections` or `share`. */
  const [open, setOpen] = useState<string | null>(null);
  // Next keeps this screen when it is left. A form typed in before a code was
  // replaced would be refused, as the table has a new version since.
  useLayoutEffect(() => () => setOpen(null), []);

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
  const panelOpen =
    editing !== undefined || open === "new" || open === "sections" || open === "share";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="text-muted-foreground">
          <p>
            {plural(venue.tables.length, "table")}, {plural(seats, "seat")}
          </p>
          <p className="text-sm">
            Waiters can take orders only at their own tables or unassigned ones.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 min-[640px]:ml-auto">
          {venue.tables.length > 0 && (
            <Link href={CODES_PATH} className={buttonVariants({ variant: "outline" })}>
              Print all codes
            </Link>
          )}
          {waiters && (
            <Button type="button" variant="outline" onClick={() => setOpen("share")}>
              Share evenly
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => setOpen("sections")}>
            Sections
          </Button>
          <Button type="button" className={SETUP_BUTTON_CLASSES} onClick={() => setOpen("new")}>
            Add table
          </Button>
        </div>
      </div>
      {waitersError && (
        <p role="alert" className="font-medium text-destructive">
          Couldn&apos;t load the waiters, so they can&apos;t be changed now. Reload the page to try
          again.
        </p>
      )}
      <div
        className={cn(
          "grid items-start gap-4",
          panelOpen && "min-[1100px]:grid-cols-[minmax(0,1fr)_23rem]",
        )}
      >
        {groups.length > 0 ? (
          <TableList groups={groups} waiters={waiters} openId={open} onEdit={setOpen} />
        ) : (
          <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
            No sections yet. Add one, then its tables.
          </p>
        )}
        {open === "new" && <AddTablePanel sections={sections} onClose={close} />}
        {open === "share" && waiters && (
          <SharePanel groups={groups} waiters={waiters} onClose={close} />
        )}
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
  /** Undefined until loaded: then who serves a table can only be read. */
  waiters: readonly Waiter[] | undefined;
  openId: string | null;
  onEdit: (id: string) => void;
}

/** Its columns follow the list's own width, which the open form narrows. */
function TableList({ groups, waiters, openId, onEdit }: TableListProps) {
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
            <th scope="col" className="hidden px-4 py-3 font-semibold @min-[480px]:table-cell">
              Now
            </th>
            <th scope="col" className="px-2 py-3 font-semibold @min-[480px]:px-4">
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
                waiters={waiters}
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
  table: DiningTable;
  waiters: readonly Waiter[] | undefined;
  open: boolean;
  onEdit: () => void;
}

function TableRow({ table, waiters, open, onEdit }: TableRowProps) {
  const status = tableStatus(table);
  const badge = <Badge tone={status.tone}>{status.label}</Badge>;
  return (
    <tr className={cn("border-t", open && "bg-role-stock-soft")}>
      <th scope="row" className="px-4 py-2.5 text-left font-normal">
        <b>{table.label}</b>
        {/* A narrow list has no room for these columns. */}
        <span className="flex flex-col items-start gap-1 text-sm text-muted-foreground @min-[480px]:hidden">
          {plural(table.seats, "seat")}
          {badge}
        </span>
      </th>
      <td className="hidden px-4 py-2.5 tabular-nums @min-[480px]:table-cell">{table.seats}</td>
      <td className="hidden px-4 py-2.5 @min-[480px]:table-cell">{badge}</td>
      <td className="px-2 py-2.5 @min-[480px]:px-4">
        {waiters ? (
          <WaiterSelect table={table} waiters={waiters} />
        ) : (
          (table.waiter?.name ?? <span className="text-muted-foreground">Unassigned</span>)
        )}
      </td>
      <td className="py-2.5 pr-3">
        <div className="flex flex-col items-stretch justify-end gap-2 @min-[640px]:flex-row">
          <Link
            href={codePath(table.id)}
            aria-label={`QR code for ${table.label}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            QR code
          </Link>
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
        </div>
      </td>
    </tr>
  );
}

/** Saves as soon as a waiter is chosen, as v4 does. */
function WaiterSelect({ table, waiters }: { table: DiningTable; waiters: readonly Waiter[] }) {
  const { assign, waiterId, refusal } = useAssignWaiter(table);
  return (
    <>
      <select
        aria-label={`Waiter for ${table.label}`}
        className={cn(
          SELECT_CLASSES,
          "w-36 @min-[480px]:w-44",
          !waiterId && "text-muted-foreground",
        )}
        value={waiterId ?? ""}
        onChange={(event) => assign(event.target.value || null)}
      >
        <option value="">Unassigned</option>
        {waiterChoices(waiters, table).map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      {refusal && (
        <p role="alert" className="mt-1 max-w-44 text-sm font-medium text-destructive">
          {refusal.fields["waiterId"] ?? refusal.message}
        </p>
      )}
    </>
  );
}
