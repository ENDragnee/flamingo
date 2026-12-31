"use client";

import type { PublicRoomType, PublicSection } from "@waldo/contracts";
import { Input } from "@waldo/ui/components/input";
import { useId, type ComponentProps, type ReactNode } from "react";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";
import { useRequestForm } from "../hooks/use-request-form";
import {
  EMPTY_LOUNGE,
  EMPTY_ROOM,
  readLoungeRequest,
  readRoomRequest,
  type Problems,
} from "../view-models/requests";
import { guestsUpTo, rateFrom } from "../view-models/site";
import { RequestFrame } from "./request-frame.client";

interface RoomRequestFormProps {
  types: readonly PublicRoomType[];
  /** Flamingo's, to call when online requests close meanwhile. */
  phone: string | null;
}

/** A guest asks for a room (EPIC-08/D4). */
export function RoomRequestForm({ types, phone }: RoomRequestFormProps) {
  const form = useRequestForm({ kind: "room", empty: EMPTY_ROOM, read: readRoomRequest });
  const { draft, problems, change } = form;
  const chosen = types.find(({ id }) => id === draft.roomTypeId);
  return (
    <RequestFrame label="Ask for a room" form={form} phone={phone}>
      <Contact draft={draft} problems={problems} onChange={change} />
      <Pair>
        <TextField
          label="Check-in"
          type="date"
          error={problems["checkInDate"]}
          value={draft.checkInDate}
          onType={(checkInDate) => change({ checkInDate })}
        />
        <TextField
          label="Check-out"
          type="date"
          // Opens the calendar near the stay. The contract decides what is right.
          min={draft.checkInDate || undefined}
          error={problems["checkOutDate"]}
          value={draft.checkOutDate}
          onType={(checkOutDate) => change({ checkOutDate })}
        />
      </Pair>
      <Pair>
        <GuestsField
          error={problems["guests"]}
          value={draft.guests}
          onType={(guests) => change({ guests })}
        />
        <SelectField
          label="Room type"
          none="No preference"
          options={types.map(({ id, name, maxGuests }) => ({
            id,
            text: `${name}, ${guestsUpTo(maxGuests).toLowerCase()}`,
          }))}
          error={problems["roomTypeId"]}
          value={draft.roomTypeId}
          onType={(roomTypeId) => change({ roomTypeId })}
        >
          {chosen && (
            <p className="text-sm text-muted-foreground">{rateFrom(chosen.nightlyRate)}</p>
          )}
        </SelectField>
      </Pair>
      <NoteField error={problems["note"]} value={draft.note} onType={(note) => change({ note })} />
    </RequestFrame>
  );
}

interface LoungeRequestFormProps {
  areas: readonly PublicSection[];
  phone: string | null;
}

/** A guest asks for a table in the lounge (EPIC-08/D4). They never pick the table (DEC-0012). */
export function LoungeRequestForm({ areas, phone }: LoungeRequestFormProps) {
  const form = useRequestForm({ kind: "lounge", empty: EMPTY_LOUNGE, read: readLoungeRequest });
  const { draft, problems, change } = form;
  return (
    <RequestFrame label="Ask for a table" form={form} phone={phone}>
      <Contact draft={draft} problems={problems} onChange={change} />
      <Pair>
        <TextField
          label="Date"
          type="date"
          error={problems["date"]}
          value={draft.date}
          onType={(date) => change({ date })}
        />
        <TextField
          label="Time"
          type="time"
          error={problems["time"]}
          value={draft.time}
          onType={(time) => change({ time })}
        />
      </Pair>
      <Pair>
        <GuestsField
          error={problems["partySize"]}
          value={draft.partySize}
          onType={(partySize) => change({ partySize })}
        />
        <SelectField
          label="Area"
          none="Any area"
          options={areas.map(({ id, name }) => ({ id, text: name }))}
          error={problems["sectionId"]}
          value={draft.sectionId}
          onType={(sectionId) => change({ sectionId })}
        />
      </Pair>
      <NoteField error={problems["note"]} value={draft.note} onType={(note) => change({ note })} />
    </RequestFrame>
  );
}

/** Side by side where there is room, each message under its own field. */
const Pair = ({ children }: { children: ReactNode }) => (
  <div className="grid items-start gap-4 sm:grid-cols-2">{children}</div>
);

interface ContactProps {
  draft: { guestName: string; phone: string };
  problems: Problems;
  onChange: (change: { guestName?: string; phone?: string }) => void;
}

/** Who asks, and the number front desk calls. */
const Contact = ({ draft, problems, onChange }: ContactProps) => (
  <Pair>
    <TextField
      label="Your name"
      autoComplete="name"
      error={problems["guestName"]}
      value={draft.guestName}
      onType={(guestName) => onChange({ guestName })}
    />
    <TextField
      label="Phone"
      type="tel"
      autoComplete="tel"
      error={problems["phone"]}
      value={draft.phone}
      onType={(phone) => onChange({ phone })}
    />
  </Pair>
);

interface TypedProps {
  error: string | undefined;
  value: string;
  onType: (value: string) => void;
}

interface TextFieldProps
  extends TypedProps, Pick<ComponentProps<"input">, "type" | "inputMode" | "autoComplete"> {
  label: string;
  min?: string | undefined;
}

function TextField({ label, error, onType, autoComplete = "off", min, ...input }: TextFieldProps) {
  const id = useId();
  return (
    <Field id={id} label={label} error={error}>
      <Input
        id={id}
        autoComplete={autoComplete}
        onChange={(event) => onType(event.target.value)}
        {...(min && { min })}
        {...input}
        {...invalid(id, error)}
      />
    </Field>
  );
}

const GuestsField = (typed: TypedProps) => (
  <TextField label="Number of guests" inputMode="numeric" {...typed} />
);

function NoteField({ error, value, onType }: TypedProps) {
  const id = useId();
  return (
    <Field id={id} label="Anything else? (optional)" error={error}>
      <textarea
        id={id}
        rows={3}
        autoComplete="off"
        value={value}
        onChange={(event) => onType(event.target.value)}
        className={`${SELECT_CLASSES} py-2`}
        {...invalid(id, error)}
      />
    </Field>
  );
}

interface SelectFieldProps extends TypedProps {
  label: string;
  /** Said for no choice, which is what it starts with. */
  none: string;
  options: { id: string; text: string }[];
  /** What to say about the choice. */
  children?: ReactNode;
}

function SelectField({ label, none, options, error, value, onType, children }: SelectFieldProps) {
  const id = useId();
  return (
    <Field id={id} label={label} error={error}>
      <select
        id={id}
        value={value}
        onChange={(event) => onType(event.target.value)}
        className={SELECT_CLASSES}
        {...invalid(id, error)}
      >
        <option value="">{none}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.text}
          </option>
        ))}
      </select>
      {children}
    </Field>
  );
}
