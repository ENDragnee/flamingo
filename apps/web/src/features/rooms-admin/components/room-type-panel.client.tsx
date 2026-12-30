"use client";

import type { RoomType } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState, type FormEvent } from "react";
import { Field, invalid, Outcome, Panel, SETUP_BUTTON_CLASSES } from "@/shared/panel-form.client";
import { useAddRoomType, useEditRoomType } from "../hooks/use-rooms-admin";
import {
  EMPTY_TYPE,
  isTypeChanged,
  readRoomType,
  roomTypeDraft,
  type Problems,
  type RoomTypeDraft,
} from "../view-models/room-types";

const NONE: Problems = {};

interface RoomTypeFieldsProps {
  draft: RoomTypeDraft;
  problems: Problems;
  /** Said under the rate. */
  rateNote?: string;
  onChange: (change: Partial<RoomTypeDraft>) => void;
}

function RoomTypeFields({ draft, problems, rateNote, onChange }: RoomTypeFieldsProps) {
  const id = useId();
  return (
    <>
      <Field id={`${id}-name`} label="Name" error={problems["name"]}>
        <Input
          id={`${id}-name`}
          autoComplete="off"
          maxLength={60}
          value={draft.name}
          onChange={(event) => onChange({ name: event.target.value })}
          {...invalid(`${id}-name`, problems["name"])}
        />
      </Field>
      <Field id={`${id}-guests`} label="Most guests" error={problems["maxGuests"]}>
        <Input
          id={`${id}-guests`}
          inputMode="numeric"
          autoComplete="off"
          value={draft.maxGuests}
          onChange={(event) => onChange({ maxGuests: event.target.value })}
          {...invalid(`${id}-guests`, problems["maxGuests"])}
        />
      </Field>
      <Field id={`${id}-rate`} label="Rate per night (ETB)" error={problems["nightlyRate"]}>
        <Input
          id={`${id}-rate`}
          inputMode="decimal"
          autoComplete="off"
          value={draft.nightlyRate}
          onChange={(event) => onChange({ nightlyRate: event.target.value })}
          aria-describedby={rateNote ? `${id}-rate-note` : undefined}
          {...invalid(`${id}-rate`, problems["nightlyRate"])}
        />
        {rateNote && (
          <p id={`${id}-rate-note`} className="text-sm text-muted-foreground">
            {rateNote}
          </p>
        )}
      </Field>
      <Field
        id={`${id}-description`}
        label="Description (optional)"
        error={problems["description"]}
      >
        <Input
          id={`${id}-description`}
          autoComplete="off"
          maxLength={500}
          value={draft.description}
          onChange={(event) => onChange({ description: event.target.value })}
          {...invalid(`${id}-description`, problems["description"])}
        />
      </Field>
    </>
  );
}

export function AddRoomTypePanel({ onClose }: { onClose: () => void }) {
  const { add, clear, pending, added, refusal } = useAddRoomType();
  const [draft, setDraft] = useState(EMPTY_TYPE);
  const [found, setFound] = useState(NONE);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const { details, problems } = readRoomType(draft);
    setFound(problems ?? NONE);
    if (details) add(details, () => setDraft(EMPTY_TYPE));
  };

  return (
    <Panel title="Add a room type" label="Add a room type" onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <RoomTypeFields
          draft={draft}
          problems={{ ...refusal?.fields, ...found }}
          onChange={(change) => {
            // What is being saved stays as it was sent.
            if (pending) return;
            setDraft((current) => ({ ...current, ...change }));
            setFound(NONE);
            clear();
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending} className={SETUP_BUTTON_CLASSES}>
            {pending ? "Adding…" : "Add room type"}
          </Button>
          <Outcome
            done={added ? `Added ${added.name}.` : null}
            refusal={refusal?.message ?? null}
          />
        </div>
      </form>
    </Panel>
  );
}

interface EditRoomTypePanelProps {
  type: RoomType;
  onClose: () => void;
}

/** Changes a room type. It can't be removed in v1 (EPIC-06/D4). */
export function EditRoomTypePanel({ type, onClose }: EditRoomTypePanelProps) {
  const { save, clear, pending, done, refusal } = useEditRoomType(type);
  /** What was typed, and the version it started from. Until then the form follows the saved type. */
  const [typed, setTyped] = useState<{ draft: RoomTypeDraft; version: number } | null>(null);
  const [found, setFound] = useState(NONE);
  const draft = typed?.draft ?? roomTypeDraft(type);
  const version = typed?.version ?? type.version;
  const changed = isTypeChanged(draft, type);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending || !changed) return;
    const { details, problems } = readRoomType(draft);
    setFound(problems ?? NONE);
    if (details) save({ ...details, version }, () => setTyped(null));
  };

  return (
    <Panel title={type.name} label={`Edit room type ${type.name}`} onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <RoomTypeFields
          draft={draft}
          problems={{ ...refusal?.fields, ...found }}
          rateNote="A new rate applies to the nights charged from now on. Nights already charged keep theirs."
          onChange={(change) => {
            if (pending) return;
            setTyped({ draft: { ...draft, ...change }, version });
            setFound(NONE);
            clear();
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending || !changed} className={SETUP_BUTTON_CLASSES}>
            {pending ? "Saving…" : "Save room type"}
          </Button>
          <Outcome done={done && !changed ? "Saved" : null} refusal={refusal?.message ?? null} />
        </div>
      </form>
    </Panel>
  );
}
