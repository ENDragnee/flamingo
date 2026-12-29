"use client";

import { useQuery } from "@tanstack/react-query";
import {
  counterServeTicket,
  getStationQueueOptions,
  getStationQueueQueryKey,
  markTicketReady,
  type Station,
  type Ticket,
} from "@waldo/api-client";
import { useQueueAction, type QueueOutcome } from "@/shared/queue-action.client";
import { doneText, ticketRefusalOf, type TicketAction } from "../view-models/tickets";

/** One station's tickets, in the server's order; `undefined` until they are known. */
export function useStationQueue(station: Station) {
  const { data, error } = useQuery(getStationQueueOptions({ path: { station } }));
  return { queue: data?.data, error: data ? null : error };
}

/** Marks one ticket ready, or serves it at the counter. */
export function useTicketAction(ticket: Ticket, onOutcome: (outcome: QueueOutcome) => void) {
  return useQueueAction<TicketAction>({
    name: ticket.label,
    send: (action, headers) => {
      const request = { path: { id: ticket.id }, headers };
      return action === "ready" ? markTicketReady(request) : counterServeTicket(request);
    },
    doneText: (action) => doneText(ticket, action),
    refusalOf: ticketRefusalOf,
    queryKey: getStationQueueQueryKey({ path: { station: ticket.station } }),
    onOutcome,
  });
}
