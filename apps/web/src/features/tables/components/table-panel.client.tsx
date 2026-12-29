"use client";

import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState, type FormEvent } from "react";
import {
  Field,
  invalid,
  Outcome,
  Panel,
  SELECT_CLASSES,
  SETUP_BUTTON_CLASSES,
} from "@/shared/panel-form.client";
import type { Section, DiningTable } from "@waldo/api-client";
import { useAddTable, useTableActions } from "../hooks/use-tables-admin";
import {
  readTable,
  tableDraft,
  tableStatus,
  type Problems,
  type TableDraft,
} from "../view-models/tables-admin";

const NONE: Problems = {};

interface TableFieldsProps {
  draft: TableDraft;
  sections: readonly Section[];
  problems: Problems;
  onChange: (change: Partial<TableDraft>) => void;
}

function TableFields({ draft, sections, problems, onChange }: TableFieldsProps) {
  const id = useId();
  return (
    <>
      <Field id={`${id}-label`} label="Label" error={problems["label"]}>
        <Input
          id={`${id}-label`}
          autoComplete="off"
          maxLength={20}
          value={draft.label}
          onChange={(event) => onChange({ label: event.target.value })}
          {...invalid(`${id}-label`, problems["label"])}
        />
      </Field>
      <Field id={`${id}-section`} label="Section" error={problems["sectionId"]}>
        <select
          id={`${id}-section`}
          className={SELECT_CLASSES}
          value={draft.sectionId}
          onChange={(event) => onChange({ sectionId: event.target.value })}
          {...invalid(`${id}-section`, problems["sectionId"])}
        >
          <option value="">Choose a section…</option>
          {sections.map((section) => (
            <option key={section.id} value={section.id}>
              {section.name}
            </option>
          ))}
        </select>
      </Field>
      <Field id={`${id}-seats`} label="Seats" error={problems["seats"]}>
        <Input
          id={`${id}-seats`}
          inputMode="numeric"
          autoComplete="off"
          value={draft.seats}
          onChange={(event) => onChange({ seats: event.target.value })}
          {...invalid(`${id}-seats`, problems["seats"])}
        />
      </Field>
    </>
  );
}

interface AddTablePanelProps {
  /** In floor order. */
  sections: readonly Section[];
  onClose: () => void;
}

/** Adds tables one after another: the section and seats stay for the next one. */
export function AddTablePanel({ sections, onClose }: AddTablePanelProps) {
  const { add, clear, pending, added, refusal } = useAddTable();
  const [draft, setDraft] = useState<TableDraft>({ label: "", sectionId: "", seats: "" });
  const [found, setFound] = useState(NONE);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { details, problems } = readTable(draft);
    setFound(problems ?? NONE);
    if (details) add(details, () => setDraft((sent) => ({ ...sent, label: "" })));
  };

  return (
    <Panel title="Add a table" label="Add a table" onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <TableFields
          draft={draft}
          sections={sections}
          problems={{ ...refusal?.fields, ...found }}
          onChange={(change) => {
            setDraft((current) => ({ ...current, ...change }));
            setFound(NONE);
            clear();
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending} className={SETUP_BUTTON_CLASSES}>
            {pending ? "Adding…" : "Add table"}
          </Button>
          <Outcome
            done={added ? `Added ${added.label}.` : null}
            refusal={refusal?.message ?? null}
          />
        </div>
      </form>
    </Panel>
  );
}

interface EditTablePanelProps extends AddTablePanelProps {
  table: DiningTable;
}

/** Changes a table's label, section or seats, or removes it while it is free. */
export function EditTablePanel({ table, sections, onClose }: EditTablePanelProps) {
  const { edit, remove } = useTableActions(table);
  /** What was typed, and the version it started from. Until then the form follows the saved table. */
  const [typed, setTyped] = useState<{ draft: TableDraft; version: number } | null>(null);
  const draft = typed?.draft ?? tableDraft(table);
  const version = typed?.version ?? table.version;
  const [found, setFound] = useState(NONE);
  const [confirming, setConfirming] = useState(false);
  const read = readTable(draft);
  const changed = JSON.stringify(read) !== JSON.stringify(readTable(tableDraft(table)));
  const { why } = tableStatus(table);
  const whyId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setFound(read.problems ?? NONE);
    if (read.details) edit.save({ ...read.details, version }, () => setTyped(null));
  };

  return (
    <Panel title={`Table ${table.label}`} label={`Edit table ${table.label}`} onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <TableFields
          draft={draft}
          sections={sections}
          problems={{ ...edit.refusal?.fields, ...found }}
          onChange={(change) => {
            setTyped({ draft: { ...draft, ...change }, version });
            setFound(NONE);
            edit.clear();
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            disabled={edit.pending || !changed}
            className={SETUP_BUTTON_CLASSES}
          >
            {edit.pending ? "Saving…" : "Save table"}
          </Button>
          <Outcome
            done={edit.done && !changed ? "Saved" : null}
            refusal={edit.refusal?.message ?? null}
          />
        </div>
      </form>
      <div className="flex flex-col gap-3 border-t pt-4">
        {why && (
          <p id={whyId} className="text-sm text-muted-foreground">
            {why}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {confirming && !why ? (
            <>
              <Button
                type="button"
                disabled={remove.pending}
                className="bg-destructive text-on-tone hover:bg-destructive hover:brightness-110"
                onClick={() => remove.run(onClose)}
              >
                {remove.pending ? "Removing…" : `Remove table ${table.label}`}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="border-destructive text-destructive"
              disabled={why !== null}
              aria-describedby={why ? whyId : undefined}
              onClick={() => setConfirming(true)}
            >
              Remove
            </Button>
          )}
        </div>
        <Outcome done={null} refusal={remove.refusal?.message ?? null} />
      </div>
    </Panel>
  );
}
