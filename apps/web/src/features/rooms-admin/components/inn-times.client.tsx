"use client";

import type { InnSettings } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useLayoutEffect, useState, type FormEvent } from "react";
import { Field, invalid, Outcome, SETUP_BUTTON_CLASSES } from "@/shared/panel-form.client";
import { useInnTimes, useSaveTimes } from "../hooks/use-inn-times";
import type { Problems } from "../view-models/room-types";
import { readTimes, timesDraft, type TimesDraft } from "../view-models/times";

const NONE: Problems = {};

/** The inn's check-in and check-out times (EPIC-06/D3, D6). */
export function InnTimes() {
  const { settings, error } = useInnTimes();
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-lg font-bold">
        Check-in and check-out
      </h2>
      {error ? (
        <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
          Couldn&apos;t load the check-in and check-out times. Reload the page to try again.
        </p>
      ) : settings ? (
        <TimesForm settings={settings} />
      ) : (
        <div aria-hidden="true" className="h-40 animate-pulse rounded-lg bg-secondary" />
      )}
    </section>
  );
}

function TimesForm({ settings }: { settings: InnSettings }) {
  const { save, clear, pending, done, refusal } = useSaveTimes();
  /** What was typed, and the version it started from. Until then the form follows the saved times. */
  const [typed, setTyped] = useState<{ draft: TimesDraft; version: number } | null>(null);
  const [found, setFound] = useState(NONE);
  const saved = timesDraft(settings);
  const draft = typed?.draft ?? saved;
  const version = typed?.version ?? settings.version;
  const changed =
    draft.checkInTime !== saved.checkInTime || draft.checkOutTime !== saved.checkOutTime;
  const problems: Problems = { ...refusal?.fields, ...found };
  const id = useId();

  // Next keeps this screen when it is left; what was typed and said is old by then.
  useLayoutEffect(
    () => () => {
      setTyped(null);
      setFound(NONE);
      clear();
    },
    [clear],
  );

  const change = (next: Partial<TimesDraft>) => {
    // What is being saved stays as it was sent.
    if (pending) return;
    setTyped({ draft: { ...draft, ...next }, version });
    setFound(NONE);
    clear();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending || !changed) return;
    const read = readTimes(draft, version);
    setFound(read.problems ?? NONE);
    if (read.body) save(read.body, () => setTyped(null));
  };

  return (
    <form
      aria-label="Check-in and check-out times"
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-lg border bg-card p-5"
    >
      <div className="flex flex-wrap gap-4">
        <Field id={`${id}-in`} label="Check-in from" error={problems["checkInTime"]}>
          <Input
            id={`${id}-in`}
            type="time"
            className="w-40"
            value={draft.checkInTime}
            onChange={(event) => change({ checkInTime: event.target.value })}
            {...invalid(`${id}-in`, problems["checkInTime"])}
          />
        </Field>
        <Field id={`${id}-out`} label="Check-out by" error={problems["checkOutTime"]}>
          <Input
            id={`${id}-out`}
            type="time"
            className="w-40"
            value={draft.checkOutTime}
            onChange={(event) => change({ checkOutTime: event.target.value })}
            {...invalid(`${id}-out`, problems["checkOutTime"])}
          />
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">
        Each new night is charged from the check-out time. A new check-out time applies from the
        next night; nights already charged stay as they are.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || !changed} className={SETUP_BUTTON_CLASSES}>
          {pending ? "Saving…" : "Save times"}
        </Button>
        <Outcome done={done && !changed ? "Saved" : null} refusal={refusal?.message ?? null} />
      </div>
    </form>
  );
}
