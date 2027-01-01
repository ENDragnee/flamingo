"use client";

import type { CreateReservation } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState, type FormEvent } from "react";
import type { Refusal } from "@/shared/api-refusal";
import { useFocusProblem } from "@/shared/focus-problem.client";
import { FormAlert, FormNote } from "@/shared/form-parts.client";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";
import type { Places } from "../hooks/use-reservation-form";
import {
  endText,
  LENGTHS,
  placeGroups,
  readReservation,
  reservationRefusalOf,
  warningIn,
  type Place,
  type Problems,
  type ReservationDraft,
  type Warning,
} from "../view-models/reservation-form";
import { lengthText } from "../view-models/reservations";

/** Wide enough for two columns on a tablet. */
export const FORM_SHEET_CLASSES = "min-[640px]:w-[40rem]";

/** Where the form is saved to, and what became of the last try. */
export interface ReservationSaving {
  send: (details: CreateReservation) => void;
  /** Forgets the last refusal. */
  clear: () => void;
  pending: boolean;
  error: Error | null;
  /** No answer came, and a second one would be a second booking: only the very same may be sent. */
  unanswered: boolean;
}

interface ReservationFormProps {
  label: string;
  submitLabel: string;
  draft: ReservationDraft;
  onChange: (draft: ReservationDraft) => void;
  /** `null` for someone who can't read the tables: the place stays as it is. */
  places: Places | null;
  /** The venue's default length, once it is known. */
  defaultMinutes: number | null;
  saving: ReservationSaving;
  refusalOf?: (error: unknown) => Refusal;
  /** It was settled elsewhere: what was typed stays to be read, and nothing can be sent. */
  decided?: boolean;
  onClose: () => void;
}

const FIELDS = ["guestName", "phone", "partySize", "date", "time", "minutes", "note"];
const PLACE_FIELDS = ["tableId", "sectionId"];

/**
 * A reservation's form (FEATURE-0502, task 2.8; EPIC-05/D16). It knows
 * neither where the tables come from nor where it is saved, so the website's
 * requests can use it too (EPIC-08/D11). A warning is asked about here and
 * sent again with its confirmation, which any edit drops (EPIC-05/D6).
 */
export function ReservationForm({
  label,
  submitLabel,
  draft,
  onChange,
  places,
  defaultMinutes,
  saving,
  refusalOf = reservationRefusalOf,
  decided = false,
  onClose,
}: ReservationFormProps) {
  const { pending, error, unanswered } = saving;
  const [found, setFound] = useState<Problems | null>(null);
  /** What was sent last, to send the very same again. */
  const [sent, setSent] = useState<CreateReservation | null>(null);
  /** The warning that was confirmed, which stays in place until there is an answer. */
  const [confirmed, setConfirmed] = useState<Warning | null>(null);
  const form = useFocusProblem(found ?? error);
  const id = useId();

  const locked = pending || unanswered || decided;
  const refusal = error && refusalOf(error);
  const problems: Problems = { ...refusal?.fields, ...found };
  const placeProblem = problems["tableId"] ?? problems["sectionId"];
  const warning = (refusal && warningIn(error, refusal)) ?? (locked ? confirmed : null);
  const saidAtField =
    refusal !== null && [...FIELDS, ...PLACE_FIELDS].some((field) => field in refusal.fields);

  const edit = (part: Partial<ReservationDraft>) => {
    // What is being sent can't be changed.
    if (locked) return;
    setFound(null);
    setConfirmed(null);
    saving.clear();
    onChange({ ...draft, ...part });
  };

  const send = (details: CreateReservation) => {
    setSent(details);
    saving.send(details);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending || decided) return;
    if (unanswered && sent) {
      send(sent);
      return;
    }
    const { details, problems: wrong } = readReservation({
      ...draft,
      // The length the form shows, should the default change meanwhile.
      minutes: draft.minutes ?? defaultMinutes,
    });
    setConfirmed(null);
    setFound(wrong ?? null);
    if (details) send(details);
  };

  const confirm = () => {
    if (pending || !sent || !warning) return;
    setConfirmed(warning);
    send({ ...sent, ...warning.confirm });
  };

  const text = (field: "guestName" | "phone" | "partySize" | "date" | "time" | "note") => ({
    id: `${id}-${field}`,
    autoComplete: "off",
    readOnly: locked,
    value: draft[field],
    onChange: (event: { target: { value: string } }) => edit({ [field]: event.target.value }),
    ...invalid(`${id}-${field}`, problems[field]),
  });
  const shownMinutes = draft.minutes ?? defaultMinutes;

  return (
    <form
      ref={form}
      aria-label={label}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      <div className="grid gap-4 min-[640px]:grid-cols-2">
        <Field id={`${id}-guestName`} label="Guest name" error={problems["guestName"]}>
          <Input maxLength={100} {...text("guestName")} />
        </Field>
        <Field id={`${id}-phone`} label="Phone" error={problems["phone"]}>
          <Input type="tel" {...text("phone")} />
        </Field>
        <Field id={`${id}-date`} label="Date" error={problems["date"]}>
          <Input type="date" {...text("date")} />
        </Field>
        <Field id={`${id}-time`} label="Start time" error={problems["time"]}>
          <Input type="time" {...text("time")} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field id={`${id}-minutes`} label="Length" error={problems["minutes"]}>
          <select
            id={`${id}-minutes`}
            className={SELECT_CLASSES}
            value={shownMinutes ?? ""}
            onChange={(event) => edit({ minutes: Number(event.target.value) })}
            {...invalid(`${id}-minutes`, problems["minutes"])}
          >
            {shownMinutes === null && <option value="">The usual length</option>}
            {LENGTHS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {lengthText(minutes)}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${id}-partySize`} label="Guests" error={problems["partySize"]}>
          <Input inputMode="numeric" maxLength={3} {...text("partySize")} />
        </Field>
      </div>
      <p className="-mt-2 text-sm text-muted-foreground empty:hidden">
        {endText(draft.time, shownMinutes)}
      </p>
      {places ? (
        <PlaceChoice
          id={`${id}-place`}
          places={places}
          chosen={draft.place}
          error={placeProblem}
          onChoose={(place) => edit({ place })}
        />
      ) : (
        <div>
          <b className="block">{draft.place?.label}</b>
          <span className="text-sm text-muted-foreground">
            You can&apos;t see the list of tables, so the place stays as it is.
          </span>
          {placeProblem && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {placeProblem}
            </p>
          )}
        </div>
      )}
      <Field id={`${id}-note`} label="Note (optional)" error={problems["note"]}>
        <Input maxLength={500} {...text("note")} />
      </Field>
      {!decided && (
        <>
          {warning && <FormNote>{warning.message}</FormNote>}
          <FormAlert>
            {unanswered
              ? "No answer came, so it may have gone through. Try again: nothing is booked twice."
              : refusal && !warning && !saidAtField
                ? refusal.message
                : null}
          </FormAlert>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              aria-disabled={pending}
              onClick={() => {
                // Whether it went through is about to be known.
                if (!pending) onClose();
              }}
            >
              Cancel
            </Button>
            {warning && !unanswered ? (
              // Not the form's own button: Enter in a field must not confirm.
              <Button
                key="confirm"
                type="button"
                className="flex-1"
                aria-disabled={pending}
                onClick={confirm}
              >
                {pending ? "Saving…" : "Save anyway"}
              </Button>
            ) : (
              <Button key="save" type="submit" className="flex-1" aria-disabled={pending}>
                {pending ? "Saving…" : unanswered ? "Try again" : submitLabel}
              </Button>
            )}
          </div>
        </>
      )}
    </form>
  );
}

interface PlaceChoiceProps {
  id: string;
  places: Places;
  chosen: Place | null;
  error: string | undefined;
  onChoose: (place: Place) => void;
}

const valueOf = ({ kind, id }: Place): string => `${kind}:${id}`;

/** Any table in a section, or one table, by section. The chosen one stays when the list lacks it. */
function PlaceChoice({ id, places, chosen, error, onChoose }: PlaceChoiceProps) {
  const { sections, failed } = places;
  const groups = placeGroups(sections ?? []);
  const all = groups.flatMap((group) => group.places);
  const listed = chosen && all.some((place) => valueOf(place) === valueOf(chosen));
  return (
    <Field id={id} label="Section or table" error={error}>
      <select
        id={id}
        className={SELECT_CLASSES}
        value={chosen ? valueOf(chosen) : ""}
        aria-busy={!sections && !failed}
        onChange={(event) => {
          const place = all.find((one) => valueOf(one) === event.target.value);
          if (place) onChoose({ kind: place.kind, id: place.id, label: place.label });
        }}
        {...invalid(id, error)}
      >
        {!chosen && (
          <option value="">{sections || failed ? "Choose a place" : "Reading the tables…"}</option>
        )}
        {chosen && !listed && <option value={valueOf(chosen)}>{chosen.label}</option>}
        {groups.map(({ name, places: options }) => (
          <optgroup key={options[0]!.id} label={name}>
            {options.map((place) => (
              <option key={valueOf(place)} value={valueOf(place)}>
                {place.says}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {failed && (
        <p role="alert" className="text-sm font-medium text-destructive">
          Couldn&apos;t read the tables. Close this and open it again.
        </p>
      )}
    </Field>
  );
}
