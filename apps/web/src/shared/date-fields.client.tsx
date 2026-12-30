"use client";

import { Input } from "@waldo/ui/components/input";
import { useId } from "react";
import type { DateProblems, Dates } from "./date-range";
import { Field, invalid } from "./panel-form.client";

interface DateFieldsProps {
  dates: Dates;
  problems: DateProblems;
  onChange: (dates: Dates) => void;
}

/** "From" and "To", each with what is wrong with it. */
export function DateFields({ dates, problems, onChange }: DateFieldsProps) {
  const id = useId();
  return (
    <>
      <Field id={`${id}-from`} label="From" error={problems.from} className="min-w-40 flex-1">
        <Input
          id={`${id}-from`}
          type="date"
          value={dates.from}
          onChange={(event) => onChange({ ...dates, from: event.target.value })}
          {...invalid(`${id}-from`, problems.from)}
        />
      </Field>
      <Field id={`${id}-to`} label="To" error={problems.to} className="min-w-40 flex-1">
        <Input
          id={`${id}-to`}
          type="date"
          value={dates.to}
          onChange={(event) => onChange({ ...dates, to: event.target.value })}
          {...invalid(`${id}-to`, problems.to)}
        />
      </Field>
    </>
  );
}
