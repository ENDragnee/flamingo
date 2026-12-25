"use client";

import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState, type FormEvent } from "react";
import { Field, invalid, Outcome, Panel, SETUP_BUTTON_CLASSES } from "@/shared/panel-form.client";
import type { VenueSection } from "@/shared/pending-api/venue";
import { useAddSection, useReorderSections, useSectionActions } from "../hooks/use-tables-admin";
import { plural, sectionGroups, shift, type SectionGroup } from "../view-models/tables-admin";

const NO_NAME = "Enter a name";

interface SectionPanelProps {
  groups: readonly SectionGroup[];
  onClose: () => void;
}

/** The section tools (venue-layout spec, "Sections"): add, rename, reorder and remove. */
export function SectionPanel({ groups, onClose }: SectionPanelProps) {
  const { reorder, saving, refusal } = useReorderSections();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  const shown = sectionGroups(
    groups.map(({ section }) => section),
    groups.flatMap(({ tables }) => tables),
    saving,
  );
  const ids = shown.map(({ section }) => section.id);

  const move = ({ id, name }: VenueSection, by: -1 | 1) => {
    const next = shift(ids, id, by);
    reorder(next);
    setMoved(`${name} is now ${next.indexOf(id) + 1} of ${next.length}`);
  };

  return (
    <Panel title="Sections" label="Sections" onClose={onClose}>
      <AddSectionForm />
      <div className="flex flex-col gap-3 border-t pt-4">
        <ul className="flex flex-col gap-1.5">
          {shown.map(({ section, tables }, index) => (
            <li key={section.id}>
              {editingId === section.id ? (
                <EditSectionForm
                  section={section}
                  tableCount={tables.length}
                  onDone={() => setEditingId(null)}
                />
              ) : (
                <div className="flex items-center gap-1 rounded-md border bg-card py-1 pr-1 pl-3">
                  <span className="min-w-0 flex-1 break-words">
                    <b className="font-semibold">{section.name}</b>{" "}
                    <span className="text-sm text-muted-foreground">
                      {plural(tables.length, "table")}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Move ${section.name} up`}
                    disabled={index === 0}
                    onClick={() => move(section, -1)}
                  >
                    ↑
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Move ${section.name} down`}
                    disabled={index === shown.length - 1}
                    onClick={() => move(section, 1)}
                  >
                    ↓
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Edit ${section.name}`}
                    onClick={() => setEditingId(section.id)}
                  >
                    Edit
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
        <Outcome done={refusal ? null : moved} refusal={refusal?.message ?? null} />
      </div>
    </Panel>
  );
}

function AddSectionForm() {
  const id = useId();
  const { add, clear, pending, added, refusal } = useAddSection();
  const [name, setName] = useState("");
  const [unnamed, setUnnamed] = useState(false);
  const error = unnamed ? NO_NAME : refusal?.fields["name"];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setUnnamed(!name.trim());
    if (name.trim()) add(name.trim(), () => setName(""));
  };

  return (
    <form noValidate onSubmit={submit} aria-label="Add a section" className="flex flex-col gap-3">
      <Field id={id} label="New section" error={error}>
        <Input
          id={id}
          autoComplete="off"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setUnnamed(false);
            clear();
          }}
          {...invalid(id, error)}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} className={SETUP_BUTTON_CLASSES}>
          {pending ? "Adding…" : "Add section"}
        </Button>
        <Outcome done={added ? `Added ${added.name}.` : null} refusal={refusal?.message ?? null} />
      </div>
    </form>
  );
}

interface EditSectionFormProps {
  section: VenueSection;
  tableCount: number;
  onDone: () => void;
}

function EditSectionForm({ section, tableCount, onDone }: EditSectionFormProps) {
  const id = useId();
  const { rename, remove, clear, pending, refusal } = useSectionActions(section);
  const [name, setName] = useState(section.name);
  const [unnamed, setUnnamed] = useState(false);
  const [removing, setRemoving] = useState(false);
  const error = unnamed ? NO_NAME : refusal?.fields["name"];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setUnnamed(!name.trim());
    if (name.trim()) rename(name.trim(), onDone);
  };

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label={`Edit ${section.name}`}
      className="flex flex-col gap-3 rounded-md border border-role-stock p-3"
    >
      <Field id={id} label="Section name" error={error}>
        <Input
          id={id}
          autoComplete="off"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setUnnamed(false);
            clear();
          }}
          {...invalid(id, error)}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending} className={SETUP_BUTTON_CLASSES}>
          Save
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        {!removing && (
          <Button
            type="button"
            variant="outline"
            className="ml-auto border-destructive text-destructive"
            onClick={() => {
              clear();
              setRemoving(true);
            }}
          >
            Remove
          </Button>
        )}
      </div>
      {removing &&
        (tableCount > 0 ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {section.name} still has {plural(tableCount, "table")}. Move or remove{" "}
            {tableCount === 1 ? "it" : "them"} first.
          </p>
        ) : (
          <Button
            type="button"
            disabled={pending}
            className="self-start bg-destructive text-on-tone hover:bg-destructive hover:brightness-110"
            onClick={() => remove(onDone)}
          >
            Remove {section.name}
          </Button>
        ))}
      <Outcome done={null} refusal={refusal?.message ?? null} />
    </form>
  );
}
