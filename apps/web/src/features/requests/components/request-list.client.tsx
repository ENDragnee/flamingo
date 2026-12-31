"use client";

import type { BookingRequest } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { LoadMore, useFocusOnMore } from "@/shared/load-more.client";
import { useNow } from "@/shared/use-now.client";
import type { VenueClock } from "@/shared/venue-clock";
import { useRequests } from "../hooks/use-requests";
import type { Allowed, Step } from "../view-models/deciding";
import { emptyText, listLabel, type Filter } from "../view-models/requests";
import { RequestCard } from "./request-card.client";

interface RequestListProps {
  filter: Filter;
  staffId: string;
  opensBookings: boolean;
  clock: VenueClock;
  may: Allowed;
  onDecide: (request: BookingRequest, step: Step) => void;
}

/** One view and kind's requests in the API's order, with "Load more" while there are others. */
export function RequestList({
  filter,
  staffId,
  opensBookings,
  clock,
  may,
  onDecide,
}: RequestListProps) {
  const { requests, problem, retry, hasMore, loadMore, loadingMore, moreProblem } = useRequests(
    filter,
    staffId,
  );
  const now = useNow();
  const more = useFocusOnMore(requests?.length ?? 0, moreProblem);

  return (
    <>
      {problem && (
        <div className="flex flex-col items-start gap-3 rounded-lg border bg-card p-5">
          <p role="alert" className="font-medium text-destructive">
            {problem}
            {requests && " The requests below may be out of date."}
          </p>
          <Button type="button" variant="outline" onClick={retry}>
            Try again
          </Button>
        </div>
      )}
      {!requests ? (
        !problem && (
          <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />
        )
      ) : requests.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          {emptyText(filter)}
        </p>
      ) : (
        <ol
          ref={more.list}
          aria-label={listLabel(filter)}
          className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-3"
        >
          {requests.map((request) => (
            <RequestCard
              key={request.id}
              request={request}
              now={now}
              clock={clock}
              opensBookings={opensBookings}
              may={may}
              onDecide={onDecide}
            />
          ))}
        </ol>
      )}
      <LoadMore
        hasMore={hasMore}
        loading={loadingMore}
        refusal={moreProblem}
        onLoad={() => {
          more.expect();
          loadMore();
        }}
      />
    </>
  );
}
