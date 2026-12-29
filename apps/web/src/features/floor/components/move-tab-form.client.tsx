"use client";

import type { OpenTabSummary } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useMoveTab } from "../hooks/use-move-tab";
import { useTableBoard } from "../hooks/use-tables";
import { freeTables } from "../view-models/tables";

interface MoveTabFormProps {
  tab: OpenTabSummary;
  staffId: string;
  onOutcome: (outcome: QueueOutcome) => void;
  onCancel: () => void;
}

/** "Move to a table": picks one of the free tables the tab's owner may use. */
export function MoveTabForm({ tab, staffId, onOutcome, onCancel }: MoveTabFormProps) {
  const { board, error } = useTableBoard();
  const { move, pending, refusal, clear } = useMoveTab(tab, onOutcome);
  const [pickedId, setPickedId] = useState("");
  const [unpicked, setUnpicked] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  // The button that opened the form is gone, and with it the keyboard's focus.
  useEffect(() => form.current?.focus(), []);

  const sections = board ? freeTables(board, staffId) : [];
  // A picked table can be taken while the form is open.
  const picked = sections.flatMap(({ tables }) => tables).find((table) => table.id === pickedId);
  const problem = unpicked && !picked ? "Choose a table" : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (picked) move(picked);
    else setUnpicked(true);
  };

  return (
    <form
      ref={form}
      tabIndex={-1}
      aria-label={`Move ${tab.tabName} to a table`}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-3 outline-none"
    >
      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          Couldn&apos;t load the tables. Reload the page to try again.
        </p>
      ) : !board ? (
        <div aria-hidden="true" className="h-11 animate-pulse rounded-md bg-secondary" />
      ) : sections.length === 0 ? (
        <p className="text-sm text-muted-foreground">No free table you may use.</p>
      ) : (
        <Field id={id} label="Table" error={problem}>
          <select
            id={id}
            className={SELECT_CLASSES}
            value={picked ? pickedId : ""}
            onChange={(event) => {
              setPickedId(event.target.value);
              setUnpicked(false);
              clear();
            }}
            {...invalid(id, problem)}
          >
            <option value="">Choose a table</option>
            {sections.map((section) => (
              <optgroup key={section.id} label={section.name}>
                {section.tables.map(({ id: tableId, label, seats }) => (
                  <option key={tableId} value={tableId}>
                    {label} · {seats} {seats === 1 ? "seat" : "seats"}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Field>
      )}
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {refusal}
      </p>
      <div className="flex gap-2">
        {sections.length > 0 && (
          <Button type="submit" className="flex-1" aria-disabled={pending}>
            {pending ? "Moving…" : "Move"}
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
