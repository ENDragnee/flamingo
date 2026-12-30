"use client";

import { addDays, localDateOf } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button, buttonVariants } from "@waldo/ui/components/button";
import Link from "next/link";
import { useId, useMemo } from "react";
import { useNow } from "@/shared/use-now.client";
import { useLatestEntries } from "../hooks/use-activity-log";
import { logClock } from "../view-models/details";
import { ACTION_WORDS, OUTCOME_LABEL, whoOf } from "../view-models/words";

const SHOWN = 8;
/** The API reads today only unless told otherwise, which is almost nothing after midnight. */
const DAYS_BACK = 30;

/** The latest 8 entries of the activity log (FEATURE-0707, task 7.1; EPIC-07/D17), as in v4. */
export function LatestEntries({ staffId, timeZone }: { staffId: string; timeZone: string }) {
  const clock = useMemo(() => logClock(timeZone), [timeZone]);
  const today = localDateOf(new Date(useNow()), timeZone);
  const { entries, refusal, retry } = useLatestEntries(
    { from: addDays(today, -DAYS_BACK), count: SHOWN },
    staffId,
  );
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-lg font-bold">
        Latest activity
      </h2>
      {refusal ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border bg-card p-5">
          <p role="alert" className="font-medium text-destructive">
            {refusal}
          </p>
          <Button type="button" variant="outline" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : !entries ? (
        <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />
      ) : entries.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          No activity in the last {DAYS_BACK} days.
        </p>
      ) : (
        <ol aria-labelledby={headingId} className="divide-y rounded-lg border bg-card">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 px-4 py-2.5 min-[640px]:grid-cols-[6.5rem_10rem_minmax(0,1fr)]"
            >
              <time dateTime={entry.at}>
                <b>{clock.time(entry.at)}</b>
                {localDateOf(new Date(entry.at), timeZone) !== today && (
                  <span className="block text-sm text-muted-foreground">
                    {clock.date(entry.at)}
                  </span>
                )}
              </time>{" "}
              <span className="min-w-0 break-words">{whoOf(entry)}</span>{" "}
              <span className="col-start-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 min-[640px]:col-start-3">
                {ACTION_WORDS[entry.action]}{" "}
                {entry.outcome !== "success" && (
                  <Badge tone="trouble">{OUTCOME_LABEL[entry.outcome]}</Badge>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      <Link
        href="/admin/audit"
        className={buttonVariants({ variant: "outline", className: "self-start" })}
      >
        Open the activity log
      </Link>
    </section>
  );
}
