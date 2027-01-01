"use client";

import type { AuditEntry } from "@waldo/api-client";
import { localDateOf } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { cn } from "@waldo/ui/lib/utils";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { emptyDates } from "@/shared/date-range";
import { LoadMore, useFocusOnMore } from "@/shared/load-more.client";
import { useNow } from "@/shared/use-now.client";
import { useSettled } from "@/shared/use-settled.client";
import { useActivityLog } from "../hooks/use-activity-log";
import { useDownload } from "../hooks/use-download";
import { logClock, type LogClock } from "../view-models/details";
import {
  historyDates,
  NO_FILTERS,
  queryOf,
  recordOf,
  sameQuery,
  type Filters,
  type LogRecord,
} from "../view-models/filters";
import { ACTION_WORDS, OUTCOME_LABEL, RECORD_LABEL, whoOf } from "../view-models/words";
import { EntryPanel } from "./entry-panel.client";
import { FilterFields } from "./filter-fields.client";

interface ActivityLogProps {
  staffId: string;
  timeZone: string;
}

/** The log as it was when a record's history was opened from one of its entries. */
interface Left {
  filters: Filters;
  entryId: string;
}

/**
 * Admin's activity log (FEATURE-0709, task 9.1; EPIC-07/D13, D17), and the
 * history of one record (FEATURE-0711, task 11.3), opened from an entry. Each
 * is a list of its own, so that going back finds the log's filters as they were.
 */
export function ActivityLog(props: ActivityLogProps) {
  const [history, setHistory] = useState<Filters | null>(null);
  const [left, setLeft] = useState<Left | null>(null);
  return history ? (
    <Log key="history" {...props} start={history} onWholeLog={() => setHistory(null)} />
  ) : (
    <Log
      key="log"
      {...props}
      start={left?.filters ?? NO_FILTERS}
      returnTo={left?.entryId}
      onHistory={(next, from) => {
        setLeft(from);
        setHistory(next);
      }}
    />
  );
}

interface LogProps extends ActivityLogProps {
  start: Filters;
  /** The entry whose record's history was just left. */
  returnTo?: string | undefined;
  onHistory?: (history: Filters, left: Left) => void;
  onWholeLog?: () => void;
}

/**
 * The entries that match the filters, newest first, after v4's. One opens
 * beside the list with its changes. It only reads.
 */
function Log({ staffId, timeZone, start, returnTo, onHistory, onWholeLog }: LogProps) {
  const [filters, setFilters] = useState(start);
  const [open, setOpen] = useState<AuditEntry | null>(null);
  const clock = useMemo(() => logClock(timeZone), [timeZone]);
  const today = localDateOf(new Date(useNow()), timeZone);
  const file = useDownload();

  const dates = useSettled(filters.dates);
  const empty = emptyDates(filters.dates);
  const incomplete = Object.keys(empty).length > 0;
  const { entries, refusal, retry, hasMore, loadMore, loadingMore, moreRefusal } = useActivityLog(
    queryOf({ ...filters, dates }),
    { staffId, today, enabled: !incomplete && Object.keys(emptyDates(dates)).length === 0 },
  );

  const query = queryOf(filters);
  // One refused with other filters says why beside the button, not at a filter changed since.
  const fileProblems =
    file.refusal && file.asked && sameQuery(file.asked, query) ? file.refusal.fields : {};
  const problems = { ...fileProblems, ...refusal?.fields, ...empty };

  // Next keeps this screen when it is left; what was open or said is old by then.
  const { clear } = file;
  const clearFile = useRef(clear);
  useEffect(() => {
    clearFile.current = clear;
  });
  useLayoutEffect(
    () => () => {
      setOpen(null);
      clearFile.current();
    },
    [],
  );

  const more = useFocusOnMore(entries?.length ?? 0, moreRefusal);

  const change = (next: Partial<Filters>) => {
    more.forget();
    setOpen(null);
    clear();
    setFilters((current) => ({ ...current, ...next }));
  };
  const rowId = useId();

  // Back from a history, the focus goes to the entry it was opened from: at
  // once while the log is cached, or else once it is read, unless it moved on.
  const results = useRef<HTMLDivElement>(null);
  const returning = useRef(returnTo);
  useEffect(() => {
    const id = returning.current;
    if (id === undefined) return;
    const { activeElement } = document;
    if (activeElement !== document.body && activeElement !== results.current) {
      returning.current = undefined;
      return;
    }
    (document.getElementById(`${rowId}-${id}`) ?? results.current)?.focus();
    if (entries) returning.current = undefined;
  }, [rowId, entries]);

  const openRecord = open && recordOf(open);
  const close = () => {
    if (open) document.getElementById(`${rowId}-${open.id}`)?.focus();
    setOpen(null);
  };

  return (
    <div
      className={cn(
        "grid items-start gap-4",
        open && "min-[1100px]:grid-cols-[minmax(0,1fr)_23rem]",
      )}
    >
      <div ref={results} tabIndex={-1} className="flex min-w-0 flex-col gap-4 outline-none">
        {filters.record && onWholeLog && (
          <HistoryHeader record={filters.record} onWholeLog={onWholeLog} />
        )}
        <FilterFields
          filters={filters}
          dates={filters.dates ?? { from: today, to: today }}
          problems={problems}
          staffId={staffId}
          onChange={change}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={incomplete || file.pending}
            onClick={() => file.download(query)}
          >
            {file.pending ? "Downloading…" : "Download CSV"}
          </Button>
          {filters.dates && !filters.record && (
            <Button type="button" variant="ghost" onClick={() => change({ dates: null })}>
              Back to today
            </Button>
          )}
          <output className="min-w-0 text-sm font-semibold break-words text-ready">
            {file.saved && `Downloaded ${file.saved}. The log shows this download too.`}
          </output>
          {file.refusal && (
            <p role="alert" className="text-sm font-medium text-destructive">
              Nothing was downloaded. {file.refusal.message}
            </p>
          )}
        </div>
        {incomplete ? (
          <Notice>Choose both dates to see the log.</Notice>
        ) : refusal ? (
          <div className="flex flex-col items-start gap-3 rounded-lg border bg-card p-5">
            <p role="alert" className="font-medium text-destructive">
              {Object.keys(refusal.fields).length > 0
                ? "Nothing to show. Change the filter marked above."
                : refusal.message}
            </p>
            {Object.keys(refusal.fields).length === 0 && (
              <Button type="button" variant="outline" onClick={retry}>
                Try again
              </Button>
            )}
          </div>
        ) : !entries ? (
          <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />
        ) : entries.length === 0 ? (
          <Notice>
            {sameQuery(query, {}) ? "Nothing is in the log for today yet." : "Nothing matches."}
          </Notice>
        ) : (
          <ol ref={more.list} aria-label="Entries" className="divide-y rounded-lg border bg-card">
            {entries.map((entry) => (
              <EntryRow
                key={entry.id}
                id={`${rowId}-${entry.id}`}
                entry={entry}
                clock={clock}
                open={entry.id === open?.id}
                onOpen={() => setOpen(entry)}
              />
            ))}
          </ol>
        )}
        <LoadMore
          hasMore={hasMore && !incomplete}
          loading={loadingMore}
          refusal={moreRefusal}
          onLoad={() => {
            more.expect();
            loadMore();
          }}
        />
      </div>
      {open && (
        <EntryPanel
          key={open.id}
          entry={open}
          staffId={staffId}
          clock={clock}
          onHistory={
            onHistory && openRecord
              ? () =>
                  onHistory(
                    {
                      ...NO_FILTERS,
                      dates: historyDates(localDateOf(new Date(open.at), timeZone), today),
                      record: openRecord,
                    },
                    { filters, entryId: open.id },
                  )
              : undefined
          }
          onClose={close}
        />
      )}
    </div>
  );
}

/** Whose history is shown, and the way back; the focus comes here, as the entry it was opened from goes. */
function HistoryHeader({ record, onWholeLog }: { record: LogRecord; onWholeLog: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
      <div className="min-w-0">
        <h2 ref={heading} tabIndex={-1} className="scroll-mt-28 text-lg font-bold outline-none">
          History of one record: {RECORD_LABEL[record.entityType]}
        </h2>
        <p className="text-sm break-words text-muted-foreground">{record.entityId}</p>
      </div>
      <Button type="button" variant="outline" onClick={onWholeLog}>
        Back to the whole log
      </Button>
    </header>
  );
}

function Notice({ children }: { children: string }) {
  return (
    <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
      {children}
    </p>
  );
}

interface EntryRowProps {
  id: string;
  entry: AuditEntry;
  clock: LogClock;
  open: boolean;
  onOpen: () => void;
}

/** When, who, what was done and why, and the outcome when it did not go through. */
function EntryRow({ id, entry, clock, open, onOpen }: EntryRowProps) {
  const { at, action, reason, outcome } = entry;
  return (
    <li>
      <button
        id={id}
        type="button"
        aria-current={open ? "true" : undefined}
        onClick={onOpen}
        className={cn(
          "grid w-full grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 px-4 py-3 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring min-[640px]:grid-cols-[6.5rem_10rem_minmax(0,1fr)]",
          open && "bg-muted",
        )}
      >
        <time dateTime={at}>
          <b className="block">{clock.time(at)}</b>{" "}
          <span className="block text-sm text-muted-foreground">{clock.date(at)}</span>
        </time>{" "}
        <span className="min-w-0 break-words">{whoOf(entry)}</span>{" "}
        <span className="col-start-2 min-w-0 break-words min-[640px]:col-start-3">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <b>{ACTION_WORDS[action]}</b>{" "}
            {outcome !== "success" && <Badge tone="trouble">{OUTCOME_LABEL[outcome]}</Badge>}
          </span>
          {reason && <span className="block text-sm text-muted-foreground">{reason}</span>}
        </span>
      </button>
    </li>
  );
}
