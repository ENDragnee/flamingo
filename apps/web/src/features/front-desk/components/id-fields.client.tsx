"use client";

import { Input } from "@waldo/ui/components/input";
import { useId } from "react";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";
import type { Problems } from "../view-models/booking-form";
import { ID_DOCUMENTS, ID_NUMBER_MAX, type IdDraft } from "../view-models/check-in";

interface IdFieldsProps {
  draft: IdDraft;
  problems: Problems;
  /** What is being sent can't be changed; `onChange` is the form's to ignore. */
  locked: boolean;
  onChange: (change: Partial<IdDraft>) => void;
}

/** The guest's ID document and its number, which check-in needs (EPIC-06/D11). */
export function IdFields({ draft, problems, locked, onChange }: IdFieldsProps) {
  const id = useId();
  const kindId = `${id}-kind`;
  const numberId = `${id}-number`;
  return (
    <div className="grid gap-4 min-[640px]:grid-cols-2">
      <Field id={kindId} label="ID document" error={problems["idDocumentType"]}>
        <select
          id={kindId}
          className={SELECT_CLASSES}
          value={draft.idDocumentType}
          onChange={(event) =>
            onChange({ idDocumentType: event.target.value as IdDraft["idDocumentType"] })
          }
          {...invalid(kindId, problems["idDocumentType"])}
        >
          <option value="">Choose the document…</option>
          {ID_DOCUMENTS.map(([kind, label]) => (
            <option key={kind} value={kind}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field id={numberId} label="ID number" error={problems["idNumber"]}>
        <Input
          id={numberId}
          autoComplete="off"
          maxLength={ID_NUMBER_MAX}
          readOnly={locked}
          value={draft.idNumber}
          onChange={(event) => onChange({ idNumber: event.target.value })}
          {...invalid(numberId, problems["idNumber"])}
        />
      </Field>
    </div>
  );
}
