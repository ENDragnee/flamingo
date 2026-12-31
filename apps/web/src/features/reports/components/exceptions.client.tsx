"use client";

import type { Exception } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Money } from "@waldo/ui/components/money";
import { useMemo } from "react";
import { Chips } from "@/shared/chips.client";
import type { Dates } from "@/shared/date-range";
import { LoadMore, useFocusOnMore } from "@/shared/load-more.client";
import { StaffFilter } from "@/shared/staff-filter.client";
import type { useExceptions } from "../hooks/use-exceptions";
import {
  amountNote,
  exceptionsQuery,
  factsOf,
  KIND_WORDS,
  kindChips,
  momentClock,
  type ExceptionFilters,
  type MomentClock,
} from "../view-models/exceptions";
import { DownloadCsv } from "./download-csv.client";
import { Failed, Part } from "./part";

interface ExceptionsProps extends ReturnType<typeof useExceptions> {
  staffId: string;
  timeZone: string;
  /** They may read the staff's names, which the staff filter lists. */
  filtersStaff: boolean;
  dates: Dates;
  filters: ExceptionFilters;
  onFilter: (filters: ExceptionFilters) => void;
}

/**
 * What admin checks (FEATURE-0708, task 8.2; EPIC-07/D11): discounts, comps,
 * voids, rejected rounds, payments by hand, overpayments, cash differences
 * and folio reversals, newest first. It only reads.
 */
export function Exceptions({
  staffId,
  timeZone,
  filtersStaff,
  dates,
  filters,
  onFilter,
  rows,
  totals,
  refusal,
  read,
  hasMore,
  loadMore,
  loadingMore,
  moreRefusal,
}: ExceptionsProps) {
  const clock = useMemo(() => momentClock(timeZone), [timeZone]);
  const more = useFocusOnMore(rows?.length ?? 0, moreRefusal);
  // The revenue report has the same dates, and says what is wrong with them.
  if (refusal && Object.keys(refusal.fields).length > 0) return null;

  const change = (next: Partial<ExceptionFilters>) => {
    more.forget();
    onFilter({ ...filters, ...next });
  };
  return (
    <Part
      title="Exceptions"
      action={<DownloadCsv report="exceptions" query={exceptionsQuery(dates, filters)} />}
    >
      <div className="mt-2 flex flex-col gap-4">
        <Chips
          legend="Kind of exception"
          options={kindChips(totals)}
          selected={filters.kind}
          onSelect={(kind) => change({ kind })}
        />
        {filtersStaff && (
          <StaffFilter
            staffId={staffId}
            selected={filters.by}
            className="max-w-xs"
            onSelect={(by) => change({ by })}
          />
        )}
        {refusal && (
          <Failed
            message={rows ? `${refusal.message} This is the list from before.` : refusal.message}
            onRetry={read}
          />
        )}
        {rows ? (
          rows.length === 0 ? (
            <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
              {filters.kind || filters.by ? "Nothing matches." : "No exceptions in these dates."}
            </p>
          ) : (
            <ol ref={more.list} aria-label="Exceptions" className="divide-y border-y">
              {rows.map((row) => (
                <ExceptionRow key={`${row.kind}-${row.id}`} exception={row} clock={clock} />
              ))}
            </ol>
          )
        ) : (
          !refusal && (
            <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />
          )
        )}
        <LoadMore
          hasMore={hasMore}
          loading={loadingMore}
          refusal={moreRefusal}
          onLoad={() => {
            more.expect();
            loadMore();
          }}
        />
      </div>
    </Part>
  );
}

/** When, what, on which bill, who and why, how much, and the kind's own fields. */
function ExceptionRow({ exception, clock }: { exception: Exception; clock: MomentClock }) {
  const { at, kind, label, staff, reason, amount } = exception;
  const words = KIND_WORDS[kind];
  const note = amountNote(exception);
  const facts = factsOf(exception, clock);
  return (
    <li
      // "Load more" moves the focus here.
      tabIndex={-1}
      className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring min-[640px]:grid-cols-[6.5rem_minmax(0,1fr)_auto]"
    >
      <time dateTime={at}>
        <b className="block">{clock.time(at)}</b>{" "}
        <span className="block text-sm text-muted-foreground">{clock.date(at)}</span>
      </time>{" "}
      <div className="min-w-0 break-words">
        <p>
          <b>{words.label}</b>
          {label && ` · ${label}`}
        </p>{" "}
        {staff && (
          <p className="text-sm text-muted-foreground">
            {words.by} {staff.name}
          </p>
        )}{" "}
        {reason && <p>Reason: {reason}</p>}{" "}
        {facts.length > 0 && (
          <dl className="flex flex-wrap gap-x-4 text-sm">
            {facts.map(({ name, text }) => (
              <div key={name} className="min-w-0">
                <dt className="inline text-muted-foreground">{name}:</dt>{" "}
                <dd className="inline break-words">{text}</dd>{" "}
              </div>
            ))}
          </dl>
        )}
      </div>{" "}
      {amount !== null && (
        <p className="col-start-2 min-[640px]:col-start-3 min-[640px]:text-right">
          <Money amount={santim(amount)} className="font-semibold" />{" "}
          {note && <span className="text-sm text-muted-foreground min-[640px]:block">{note}</span>}
        </p>
      )}
    </li>
  );
}
