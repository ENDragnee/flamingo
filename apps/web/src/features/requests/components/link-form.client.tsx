"use client";

import type { BookingRequest } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState, type FormEvent } from "react";
import { useFocusProblem } from "@/shared/focus-problem.client";
import { FormAlert } from "@/shared/form-parts.client";
import { Field } from "@/shared/panel-form.client";
import { useSettled } from "@/shared/use-settled.client";
import type { VenueClock } from "@/shared/venue-clock";
import {
  useBookingsToLink,
  useRequest,
  useReservationsToLink,
  type Deciding,
} from "../hooks/use-deciding";
import {
  bookingOption,
  linkedRequestId,
  linkRefusalText,
  madeOf,
  NO_ANSWER,
  phoneToFind,
  reservationOptions,
  type LinkOption,
} from "../view-models/deciding";

interface LinkProps {
  request: BookingRequest;
  staffId: string;
  deciding: Deciding;
  onClose: () => void;
}

/** A booking made by hand, found by the request's phone or by what staff type (EPIC-08/D12). */
export function LinkBooking(props: LinkProps) {
  const { request, staffId, deciding } = props;
  const id = useId();
  const [search, setSearch] = useState(() => phoneToFind(request.phone));
  const settled = useSettled(search.trim());
  const { found, problem, retry } = useBookingsToLink(settled, staffId);
  return (
    <>
      {/* Outside the form, where Enter would send it. */}
      <Field id={`${id}-search`} label="Search by name, phone or room number" error={undefined}>
        <Input
          id={`${id}-search`}
          type="search"
          autoComplete="off"
          maxLength={100}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            deciding.clear();
          }}
        />
      </Field>
      <LinkForm
        {...props}
        options={found?.map((booking) => bookingOption(booking, request))}
        problem={problem}
        onRetry={retry}
        none={
          settled
            ? `No booking that is still open matches "${settled}".`
            : "Type a name, phone or room number to find the booking."
        }
        onLink={(bookingId) =>
          deciding.send({ to: "booking", body: { version: request.version, bookingId } })
        }
      />
    </>
  );
}

/** A reservation made by hand, from the lounge's Today and Coming up lists (EPIC-08/D12). */
export function LinkReservation({ clock, ...props }: LinkProps & { clock: VenueClock }) {
  const { request, staffId, deciding } = props;
  const { found, problem, retry } = useReservationsToLink(staffId);
  return (
    <LinkForm
      {...props}
      options={found && reservationOptions(found, request, clock)}
      problem={problem}
      onRetry={retry}
      none="No reservations today or coming up."
      onLink={(reservationId) =>
        deciding.send({ to: "reservation", body: { version: request.version, reservationId } })
      }
    />
  );
}

interface LinkFormProps extends LinkProps {
  /** `undefined` while they are read. */
  options: LinkOption[] | undefined;
  /** Why they could not be read. */
  problem: string | null;
  onRetry: () => void;
  /** What to say when there are none. */
  none: string;
  onLink: (id: string) => void;
}

function LinkForm({
  request: { kind },
  staffId,
  deciding,
  onClose,
  options,
  problem,
  onRetry,
  none,
  onLink,
}: LinkFormProps) {
  const { pending, error, unanswered } = deciding;
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [missing, setMissing] = useState<object | null>(null);
  const form = useFocusProblem(missing);
  const id = useId();
  const made = madeOf(kind);
  const otherId = linkedRequestId(error);
  const { request: other } = useRequest(otherId ?? "", staffId, otherId !== null);
  // One that ended or that another search leaves out is no longer chosen.
  const chosen = options?.find((option) => option.id === chosenId);
  const wrong = missing && !chosen ? `Choose a ${made}` : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (chosen) onLink(chosen.id);
    else setMissing({});
  };

  return (
    <form
      ref={form}
      aria-label={`Link a ${made}`}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      {problem ? (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="font-medium text-destructive">
            {problem}
          </p>
          <Button type="button" variant="outline" onClick={onRetry}>
            Try again
          </Button>
        </div>
      ) : !options ? (
        <div aria-hidden="true" className="h-24 animate-pulse rounded-md bg-secondary" />
      ) : options.length === 0 ? (
        <output className="rounded-lg border border-dashed p-5 text-muted-foreground">
          {none}
        </output>
      ) : (
        <fieldset
          className="min-w-0"
          {...(wrong && { "aria-invalid": true, "aria-describedby": `${id}-error` })}
        >
          <legend className="mb-2 font-semibold">Which {made}?</legend>
          <div className="flex max-h-[45dvh] flex-col gap-2 overflow-y-auto p-0.5">
            {options.map((option) => (
              <label
                key={option.id}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border bg-card px-3.5 py-2 has-checked:border-role-front-desk has-checked:bg-role-front-desk-soft has-focus-visible:ring-2 has-focus-visible:ring-ring"
              >
                <input
                  type="radio"
                  name={`${id}-which`}
                  className="size-4 shrink-0 accent-role-front-desk outline-none"
                  checked={option.id === chosenId}
                  onChange={() => {
                    if (pending) return;
                    setChosenId(option.id);
                    setMissing(null);
                    deciding.clear();
                  }}
                />
                <span className="min-w-0 flex-1 break-words">
                  <b>{option.guestName}</b> <span className="block text-sm">{option.when}</span>{" "}
                  <span className="block text-sm text-muted-foreground">
                    {[option.what, option.phone].filter(Boolean).join(", ")}
                  </span>
                </span>{" "}
                {option.marks.length > 0 && (
                  <span className="flex flex-col items-end gap-1">
                    {option.marks.map((mark) => (
                      <Badge key={mark} tone="neutral">
                        {mark}
                      </Badge>
                    ))}
                  </span>
                )}
              </label>
            ))}
          </div>
          {wrong && (
            <p id={`${id}-error`} className="mt-1.5 text-sm font-medium text-destructive">
              {wrong}
            </p>
          )}
        </fieldset>
      )}
      <FormAlert>{unanswered ? NO_ANSWER : error && linkRefusalText(error, kind, other)}</FormAlert>
      <div className="flex gap-2">
        <Button type="button" variant="outline" aria-disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        {options && options.length > 0 && (
          <Button type="submit" className="flex-1" aria-disabled={pending}>
            {pending ? "Linking…" : unanswered ? "Try again" : `Link ${made}`}
          </Button>
        )}
      </div>
    </form>
  );
}
