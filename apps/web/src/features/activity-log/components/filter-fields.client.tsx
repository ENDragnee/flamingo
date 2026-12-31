"use client";

import type { AuditOutcome } from "@waldo/api-client";
import { AUDIT_ACTION_GROUP_KEYS } from "@waldo/contracts";
import { useId } from "react";
import { Chips } from "@/shared/chips.client";
import { DateFields } from "@/shared/date-fields.client";
import type { Dates } from "@/shared/date-range";
import { Field, SELECT_CLASSES } from "@/shared/panel-form.client";
import { StaffFilter } from "@/shared/staff-filter.client";
import type { FieldProblems, Filters } from "../view-models/filters";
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
  return (
    <>
      <div className="flex flex-wrap items-start gap-3">
        <DateFields
          dates={dates}
          problems={problems}
          onChange={(next) => onChange({ dates: next })}
        />
        <StaffFilter
          staffId={staffId}
          selected={filters.actorId}
          problem={problems.actorId}
          className="min-w-48 flex-1"
          onSelect={(actorId) => onChange({ actorId })}
        />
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
