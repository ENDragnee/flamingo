"use client";

import type { AuditEntry, AuditEntryDetail } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import type { ReactNode } from "react";
import { Panel } from "@/shared/panel-form.client";
import { useEntryDetails } from "../hooks/use-activity-log";
import { changeLine, factsOf, hasNumber, type LogClock } from "../view-models/details";
import { ACTION_WORDS, OUTCOME_LABEL, RECORD_LABEL, whoOf } from "../view-models/words";

interface EntryPanelProps {
  /** As the list has it, shown while the rest is read. */
  entry: AuditEntry;
  staffId: string;
  clock: LogClock;
  /** Shows every entry of its record; left out when it has none, or they are shown already. */
  onHistory: (() => void) | undefined;
  onClose: () => void;
}

/** One entry in full (EPIC-07/D13). It only shows: nobody can change or delete an entry. */
export function EntryPanel({ entry, staffId, clock, onHistory, onClose }: EntryPanelProps) {
  const { details, refusal, retry } = useEntryDetails(entry.id, staffId);
  return (
    <Panel title={ACTION_WORDS[entry.action]} label="Entry" onClose={onClose}>
      <dl className="flex flex-col gap-3">
        <Fact name="When">{clock.exact(entry.at)}</Fact>
        <Fact name="Who">{whoOf(entry)}</Fact>
        <Fact name="Outcome">{OUTCOME_LABEL[entry.outcome]}</Fact>
        {entry.reason && <Fact name="Reason">{entry.reason}</Fact>}
        <Fact name="Record">
          {RECORD_LABEL[entry.entityType]}
          {entry.entityId && (
            <span className="block text-sm text-muted-foreground">{entry.entityId}</span>
          )}
        </Fact>
      </dl>
      {onHistory && (
        <Button type="button" variant="outline" className="self-start" onClick={onHistory}>
          Show this record&apos;s history
        </Button>
      )}
      {details ? (
        <Details details={details} />
      ) : refusal ? (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="font-medium text-destructive">
            {refusal}
          </p>
          <Button type="button" variant="outline" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : (
        <div aria-hidden="true" className="h-32 shrink-0 animate-pulse rounded-lg bg-secondary" />
      )}
    </Panel>
  );
}

function Details({ details }: { details: AuditEntryDetail }) {
  const { changes, truncated } = details.changes;
  const facts = factsOf(details.metadata);
  const request = [
    { name: "Request", text: details.requestId },
    { name: "IP address", text: details.ipAddress },
    { name: "Browser", text: details.userAgent },
  ].filter(({ text }) => text !== null);
  return (
    <>
      <Part title="Changes">
        {changes.length === 0 ? (
          <p className="text-muted-foreground">This entry has no changed fields.</p>
        ) : (
          <ul aria-label="Changes" className="flex flex-col gap-3">
            {changes.map((change) => {
              const { field, sides } = changeLine(change);
              return (
                <li key={change.path} className="rounded-md bg-muted/50 px-3 py-2">
                  <b className="break-words">{field}</b>
                  {sides.map(({ label, text }) => (
                    <p key={label} className="break-words whitespace-pre-wrap">
                      <span className="text-muted-foreground">{label}:</span> {text}
                    </p>
                  ))}
                </li>
              );
            })}
          </ul>
        )}
        {truncated && <p className="font-medium">There were more changes than are listed here.</p>}
        {changes.some(({ before, after }) => hasNumber(before) || hasNumber(after)) && (
          <p className="text-sm text-muted-foreground">
            Amounts of money are in santim: 100 santim is 1 ETB.
          </p>
        )}
      </Part>
      {facts.length > 0 && (
        <Part title="More about it">
          <dl className="flex flex-col gap-3">
            {facts.map(({ field, text }) => (
              <Fact key={field} name={field}>
                {text}
              </Fact>
            ))}
          </dl>
        </Part>
      )}
      {request.length > 0 && (
        <Part title="Where it came from">
          <dl className="flex flex-col gap-3">
            {request.map(({ name, text }) => (
              <Fact key={name} name={name}>
                {text}
              </Fact>
            ))}
          </dl>
        </Part>
      )}
    </>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t pt-4">
      <h3 className="font-bold">{title}</h3>
      {children}
    </section>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{name}</dt>
      <dd className="break-words whitespace-pre-wrap">{children}</dd>
    </div>
  );
}
