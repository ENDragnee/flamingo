import {
  configureApiClient,
  type ApprovalQueueEntry,
  type RejectRound,
  type RoundItem,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { refuse } from "@/shared/testing/refusals";

export const roundItem = (item: Partial<RoundItem> = {}): RoundItem => ({
  id: "line-1",
  menuItemId: "item-1",
  serveId: "serve-1",
  itemName: "St. George",
  serveName: "Regular",
  station: "bar",
  unitPrice: 12_000,
  quantity: 2,
  note: null,
  ticketId: null,
  ...item,
});

/** A pending round, sent five minutes before now unless `sentAt` says otherwise. */
export function waitingRound(
  id: string,
  label: string,
  items: RoundItem[] = [roundItem()],
  sentAt = new Date(Date.now() - 5 * 60_000).toISOString(),
): ApprovalQueueEntry {
  return {
    round: {
      id,
      billId: `bill-${id}`,
      seq: 1,
      status: "pending",
      items,
      tickets: [],
      subtotal: items.reduce((sum, { unitPrice, quantity }) => sum + unitPrice * quantity, 0),
      sentAt,
      decidedAt: null,
      decidedBy: null,
      rejectReason: null,
      rejectNote: null,
      version: 1,
    },
    bill: { id: `bill-${id}`, number: 1042, label },
    owner: { id: "waiter-1", name: "Hana Girma" },
  };
}

/** A decision as the API got it. */
export interface Received {
  id: string;
  decision: "approve" | RejectRound;
  key: string | null;
}

/** The approval routes, for component tests, on a queue of `waiting` rounds. */
export function createApprovalHandlers(waiting: readonly ApprovalQueueEntry[]) {
  configureApiClient("http://localhost/api/v1");
  let queue = [...waiting];
  const received: Received[] = [];

  const decide = (id: string) => {
    const entry = queue.find(({ round }) => round.id === id);
    if (!entry) return refuse(409, "record_changed", "This round was already handled");
    queue = queue.filter((other) => other !== entry);
    return HttpResponse.json({ data: entry.round });
  };

  return {
    received,
    /** Another cashier decides the round; this screen has not heard yet. */
    decideElsewhere: (id: string) => {
      queue = queue.filter(({ round }) => round.id !== id);
    },
    handlers: [
      http.get("*/api/v1/approvals", () => HttpResponse.json({ data: queue })),
      http.post<{ id: string }>("*/api/v1/rounds/:id/approve", ({ request, params: { id } }) => {
        received.push({ id, decision: "approve", key: request.headers.get("idempotency-key") });
        return decide(id);
      }),
      http.post<{ id: string }>(
        "*/api/v1/rounds/:id/reject",
        async ({ request, params: { id } }) => {
          const decision = (await request.json()) as RejectRound;
          received.push({ id, decision, key: request.headers.get("idempotency-key") });
          return decide(id);
        },
      ),
    ],
  };
}
