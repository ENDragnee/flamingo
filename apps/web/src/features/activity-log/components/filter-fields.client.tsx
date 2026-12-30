"use client";

import type { AuditOutcome } from "@waldo/api-client";
import { AUDIT_ACTION_GROUP_KEYS } from "@waldo/contracts";
import { Input } from "@waldo/ui/components/input";
import { useId } from "react";
import { Chips } from "@/shared/chips.client";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";
import { useActors } from "../hooks/use-activity-log";
import type { Dates, FieldProblems, Filters } from "../view-models/filters";
import { GROUP_LABEL } from "../view-models/words";

const GROUPS = [
  { value: "", label: "All" },
  ...AUDIT_ACTION_GROUP_KEYS.map((group) => ({ value: group, label: GROUP_LABEL[group] })),
] as const;

const OUTCOMES: readonly { value: AuditOutcome | ""; label: string }[] = [
  { value: "", label: "Every outcome" },
  { value: "success", label: "Done" },
  { value: "denied", label: "Refused, or failed sign-in" },
  { value: "failure", label: "Failed" },
];

interface FilterFieldsProps {
  filters: Filters;
  /** The dates on screen: those chosen, or the venue's today. */
  dates: Dates;
  problems: FieldProblems;
  staffId: string;
  onChange: (change: Partial<Filters>) => void;
}

/** The dates, a staff member, the outcome, and a chip for each group of actions (EPIC-07/D13). */
export function FilterFields({ filters, dates, problems, staffId, onChange }: FilterFieldsProps) {
  const id = useId();
  const { actors, failed } = useActors(staffId);
  const actorProblem =
    problems.actorId ??
    (failed ? "Couldn't load the staff. Reload the page to try again." : undefined);
  return (
    <>
      <div className="flex flex-wrap items-start gap-3">
        <Field id={`${id}-from`} label="From" error={problems.from} className="min-w-40 flex-1">
          <Input
            id={`${id}-from`}
            type="date"
            value={dates.from}
            onChange={(event) => onChange({ dates: { ...dates, from: event.target.value } })}
            {...invalid(`${id}-from`, problems.from)}
          />
        </Field>
        <Field id={`${id}-to`} label="To" error={problems.to} className="min-w-40 flex-1">
          <Input
            id={`${id}-to`}
            type="date"
            value={dates.to}
            onChange={(event) => onChange({ dates: { ...dates, to: event.target.value } })}
            {...invalid(`${id}-to`, problems.to)}
          />
        </Field>
        <Field
          id={`${id}-actor`}
          label="Staff member"
          error={actorProblem}
          className="min-w-48 flex-1"
        >
          <select
            id={`${id}-actor`}
            className={SELECT_CLASSES}
            value={filters.actorId}
            onChange={(event) => onChange({ actorId: event.target.value })}
            {...invalid(`${id}-actor`, actorProblem)}
          >
            <option value="">All staff</option>
            {actors.map((actor) => (
              <option key={actor.id} value={actor.id}>
                {actor.deactivated ? `${actor.name} (deactivated)` : actor.name}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${id}-outcome`} label="Outcome" error={undefined} className="min-w-48 flex-1">
          <select
            id={`${id}-outcome`}
            className={SELECT_CLASSES}
            value={filters.outcome}
            onChange={(event) => onChange({ outcome: event.target.value as Filters["outcome"] })}
          >
            {OUTCOMES.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Chips
        legend="What was done"
        options={GROUPS}
        selected={filters.group}
        onSelect={(group) => onChange({ group })}
      />
    </>
  );
}
