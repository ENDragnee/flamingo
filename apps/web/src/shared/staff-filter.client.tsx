"use client";

import { useQuery } from "@tanstack/react-query";
import { listAuditActors, listAuditActorsQueryKey } from "@waldo/api-client";
import { useId } from "react";
import { Field, invalid, SELECT_CLASSES } from "./panel-form.client";

/** Every staff account, for the filter. */
function useActors(staffId: string) {
  const { data, isError } = useQuery({
    queryKey: [...listAuditActorsQueryKey(), staffId],
    queryFn: async ({ signal }) =>
      (await listAuditActors({ signal, throwOnError: true })).data.data.actors,
  });
  return { actors: data ?? [], failed: isError && !data };
}

interface StaffFilterProps {
  /** Who is signed in: their answers are cached apart from anyone else's. */
  staffId: string;
  /** The account chosen, or "" for all of them. */
  selected: string;
  problem?: string | undefined;
  className?: string;
  onSelect: (id: string) => void;
}

/**
 * One staff member or all of them, deactivated ones marked. The names need
 * `staff.audit.view` (EPIC-07/D13), so show it only to who may read them.
 */
export function StaffFilter({ staffId, selected, problem, className, onSelect }: StaffFilterProps) {
  const id = useId();
  const { actors, failed } = useActors(staffId);
  const error =
    problem ?? (failed ? "Couldn't load the staff. Reload the page to try again." : undefined);
  return (
    <Field id={id} label="Staff member" error={error} {...(className && { className })}>
      <select
        id={id}
        className={SELECT_CLASSES}
        value={selected}
        onChange={(event) => onSelect(event.target.value)}
        {...invalid(id, error)}
      >
        <option value="">All staff</option>
        {actors.map((actor) => (
          <option key={actor.id} value={actor.id}>
            {actor.deactivated ? `${actor.name} (deactivated)` : actor.name}
          </option>
        ))}
      </select>
    </Field>
  );
}
