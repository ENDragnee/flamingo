"use client";

import { useMemo, useState } from "react";
import { Chips } from "@/shared/chips.client";
import { venueClock } from "@/shared/venue-clock";
import { useOpenCounts } from "../hooks/use-requests";
import { kindChips, viewChips, type Filter } from "../view-models/requests";
import { RequestList } from "./request-list.client";

interface RequestsProps {
  staffId: string;
  /** They may open the booking a request became. */
  opensBookings: boolean;
  /** The venue's, which every date and time here is in. */
  timeZone: string;
}

/**
 * The room and table requests guests send from the website (FEATURE-0810,
 * task 10.1; EPIC-08/D22), after v4's `webV`: the open ones, oldest first,
 * and those confirmed and declined, by kind. For reading; deciding is 10.2.
 */
export function Requests({ staffId, opensBookings, timeZone }: RequestsProps) {
  const [filter, setFilter] = useState<Filter>({ view: "open", kind: "all" });
  const counts = useOpenCounts(staffId);
  const clock = useMemo(() => venueClock(timeZone), [timeZone]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Chips
          legend="Which requests"
          options={viewChips(counts)}
          selected={filter.view}
          onSelect={(view) => setFilter((current) => ({ ...current, view }))}
        />
        <Chips
          legend="Room or table"
          options={kindChips(filter.view, counts)}
          selected={filter.kind}
          onSelect={(kind) => setFilter((current) => ({ ...current, kind }))}
        />
      </div>
      <RequestList
        key={`${filter.view}:${filter.kind}`}
        filter={filter}
        staffId={staffId}
        opensBookings={opensBookings}
        clock={clock}
      />
    </div>
  );
}
