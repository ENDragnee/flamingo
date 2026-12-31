import {
  configureApiClient,
  type AddDraftItem,
  type Bill,
  type OrderableItem,
  type Round,
  type RoundItem,
  type RoundTicket,
  type UpdateDraftItem,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { refuse } from "@/shared/testing/refusals";
import { ME } from "./floor-api";

/** What can be ordered: one serve each, but for the draft beer. */
export const MOJITO = orderable("Mojito", { Regular: 38_000 });
export const TIBS = orderable("Tibs", { Regular: 42_000 }, "kitchen");
export const BEER = orderable("Draft beer", { "0.3 L": 7_500, "0.5 L": 11_000 });
const ITEMS = [MOJITO, TIBS, BEER];

function orderable(
  name: string,
  serves: Record<string, number>,
  station: OrderableItem["station"] = "bar",
): OrderableItem {
  return {
    id: `item-${name}`,
    name,
    description: null,
    station,
    tags: [],
    soldOut: false,
    serves: Object.entries(serves).map(([serve, price]) => ({
      id: `serve-${name}-${serve}`,
      name: serve,
      price,
    })),
  };
}

let lines = 0;
/** A line of an item's first serve. */
export function lineOf(item: OrderableItem, line: Partial<RoundItem> = {}): RoundItem {
  const [serve] = item.serves;
  return {
    id: `line-${++lines}`,
    menuItemId: item.id,
    serveId: serve!.id,
    itemName: item.name,
    serveName: serve!.name,
    station: item.station,
    unitPrice: serve!.price,
    quantity: 1,
    note: null,
    ticketId: null,
    ...line,
  };
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

export const roundOf = (
  seq: number,
  status: Round["status"],
  items: RoundItem[],
  round: Partial<Round> = {},
): Round => ({
  id: `round-${seq}`,
  billId: "bill-1",
  seq,
  status,
  items,
  tickets: [],
  subtotal: 0, // `createBillHandlers` works it out.
  sentAt: status === "draft" ? null : minutesAgo(5),
  decidedAt: null,
  decidedBy: null,
  rejectReason: null,
  rejectNote: null,
  version: 0,
  ...round,
});

/** An approved round with one ticket per line: the bar's "B-1", the kitchen's "K-1". */
export function approvedRound(
  seq: number,
  ordered: readonly [item: OrderableItem, status: RoundTicket["status"]][],
): Round {
  const tickets = ordered.map(([{ station }, status]): RoundTicket => {
    const label = `${station === "bar" ? "B" : "K"}-${seq}`;
    const readyAt = status === "ready" || status === "served" ? minutesAgo(3) : null;
    return { id: `ticket-${label}`, station, label, status, readyAt, servedAt: null };
  });
  const items = ordered.map(([item], index) => lineOf(item, { ticketId: tickets[index]!.id }));
  return roundOf(seq, "approved", items, { tickets });
}

const totalOf = (rounds: readonly Round[], ...statuses: Round["status"][]) =>
  rounds
    .filter(({ status }) => statuses.includes(status))
    .reduce((total, { subtotal }) => total + subtotal, 0);

/**
 * One bill's routes for component tests, with the server's rules (EPIC-03/D1,
 * D4), as `ME`. `next` changes how the next write goes: `lost` makes it and
 * loses the answer, `unmade` never reaches the server.
 */
export function createBillHandlers(start: Partial<Bill> = {}) {
  configureApiClient("http://localhost/api/v1");
  const bill: Bill = structuredClone({
    id: "bill-1",
    number: 1042,
    kind: "table",
    status: "open",
    table: { id: "table-V1", label: "V1" },
    tabName: null,
    owner: ME,
    openedAt: new Date().toISOString(),
    total: 0,
    pendingTotal: 0,
    rounds: [],
    version: 0,
    ...start,
  });
  const menu = structuredClone(ITEMS);
  /** Servings left by serve id; a serve that is not in it is not tracked (EPIC-09/D4). */
  const left: Record<string, number> = {};
  /** Each write as the API got it: "POST draft/items serve-Mojito-Regular ×1". */
  const received: string[] = [];
  const sendKeys: (string | null)[] = [];
  const answers = new Map<string, () => Response>();
  const next: { answer: "lost" | "unmade" | null } = { answer: null };

  const view = (): Bill => {
    for (const round of bill.rounds) {
      round.subtotal = round.items.reduce((sum, one) => sum + one.unitPrice * one.quantity, 0);
    }
    const total = totalOf(bill.rounds, "approved", "served");
    return structuredClone({ ...bill, total, pendingTotal: totalOf(bill.rounds, "pending") });
  };
  const answer = () => HttpResponse.json({ data: view() });
  const draft = () => bill.rounds.find(({ status }) => status === "draft");
  const serveById = (id: string) =>
    menu
      .flatMap((item) => item.serves.map((serve) => ({ item, serve })))
      .find(({ serve }) => serve.id === id);

  /** Runs a write by the rules every one of them has, and may lose its answer. */
  const write = (what: string, make: () => Response): Response => {
    received.push(what);
    const { answer: fate } = next;
    next.answer = null;
    if (fate === "unmade") return HttpResponse.error();
    const made =
      bill.owner.id !== ME.id
        ? refuse(403, "forbidden", "Only the bill's owner can do this")
        : bill.status !== "open"
          ? refuse(409, "conflict", "This bill is closed")
          : make();
    return fate === "lost" ? HttpResponse.error() : made;
  };
  const onLine = (id: string, make: (round: Round, line: RoundItem) => void) => {
    const round = bill.rounds.find(({ items }) => items.some((line) => line.id === id));
    if (!round) return refuse(404, "not_found", "No such item on this bill");
    if (round.status !== "draft") {
      return refuse(
        409,
        "conflict",
        "This round was sent to the cashier and can no longer be changed",
      );
    }
    make(
      round,
      round.items.find((line) => line.id === id)!,
    );
    return answer();
  };

  /** The first answer to a key is every later one's too. */
  const once = (key: string, make: () => Response): Response => {
    const earlier = answers.get(key);
    if (earlier) return earlier();
    const response = make();
    answers.set(key, () => response.clone());
    return response.clone();
  };

  /** Also on a paid bill, as the API does (EPIC-03/D6). */
  const markServed = (id: string): Response => {
    const round = bill.rounds.find(({ tickets }) => tickets.some((one) => one.id === id));
    const ticket = round?.tickets.find((one) => one.id === id);
    if (!round || !ticket) return refuse(404, "not_found", "No such ticket");
    if (ticket.status === "queued") return refuse(409, "conflict", "This ticket is not ready yet");
    if (ticket.status !== "ready") {
      return refuse(409, "record_changed", "This ticket was already handled");
    }
    ticket.status = "served";
    if (round.tickets.every(({ status }) => status === "served")) round.status = "served";
    return HttpResponse.json({ data: { id } });
  };

  const send = (id: string): Response => {
    const round = bill.rounds.find((one) => one.id === id);
    if (round?.status !== "draft") {
      return refuse(409, "record_changed", "This record was already handled");
    }
    const named = (line: RoundItem) => ({
      roundItemId: line.id,
      itemName: line.itemName,
      serveName: line.serveName,
    });
    const gone = round.items.filter(
      ({ serveId }) => serveById(serveId)!.item.soldOut || left[serveId] === 0,
    );
    if (gone.length > 0) {
      const names = gone.map(({ itemName }) => itemName).join(", ");
      return refuse(
        409,
        "conflict",
        `Not available any more: ${names}. Remove them and send again`,
        { reason: "unavailable", lines: gone.map(named) },
      );
    }
    const prices = round.items.flatMap((line) => {
      const newPrice = serveById(line.serveId)!.serve.price;
      const oldPrice = line.unitPrice;
      line.unitPrice = newPrice;
      return newPrice === oldPrice ? [] : [{ ...named(line), oldPrice, newPrice }];
    });
    if (prices.length > 0) {
      return refuse(
        409,
        "conflict",
        "Prices changed since these items were added. Check them and send again",
        { reason: "prices_changed", prices },
      );
    }
    Object.assign(round, {
      status: "pending",
      sentAt: new Date().toISOString(),
      rejectReason: null,
      rejectNote: null,
      version: round.version + 1,
    });
    return answer();
  };

  return {
    bill,
    menu,
    left,
    received,
    sendKeys,
    next,
    /** The draft as it is on the server: "2× Mojito (no ice)". */
    draftLines: () =>
      draft()?.items.map(
        ({ quantity, itemName, note }) => `${quantity}× ${itemName}${note ? ` (${note})` : ""}`,
      ) ?? null,
    handlers: [
      http.get("*/api/v1/menu", () =>
        HttpResponse.json({
          data: { categories: [{ id: "c-1", name: "Everything", items: menu, children: [] }] },
        }),
      ),
      http.get("*/api/v1/stock/servings-left", () => {
        const serves = Object.entries(left).map(([serveId, count]) => ({ serveId, left: count }));
        return HttpResponse.json({ data: { tracking: true, serves } });
      }),
      http.get<{ id: string }>("*/api/v1/bills/:id", ({ params: { id } }) =>
        id === bill.id ? answer() : refuse(404, "not_found", "No such bill"),
      ),
      http.post<never, AddDraftItem>("*/api/v1/bills/:id/draft/items", async ({ request }) => {
        const { serveId, quantity, note = null } = await request.json();
        return write(`POST draft/items ${serveId} ×${quantity}`, () => {
          const { item, serve } = serveById(serveId)!;
          if (item.soldOut) return refuse(409, "conflict", `${item.name} is sold out`);
          if (left[serveId] === 0) {
            const message = `${item.name}, ${serve.name}: none left in stock`;
            return refuse(409, "conflict", message, { reason: "none_left" });
          }
          let round = draft();
          if (!round) {
            round = roundOf(Math.max(0, ...bill.rounds.map(({ seq }) => seq)) + 1, "draft", []);
            bill.rounds.push(round);
          }
          const same = round.items.find((one) => one.serveId === serveId && one.note === note);
          if (same) same.quantity += quantity;
          else {
            const { id, name: serveName, price: unitPrice } = serve;
            round.items.push(lineOf(item, { serveId: id, serveName, unitPrice, quantity, note }));
          }
          return answer();
        });
      }),
      http.patch<{ itemId: string }, UpdateDraftItem>(
        "*/api/v1/bills/:id/draft/items/:itemId",
        async ({ request, params: { itemId } }) => {
          const { quantity, note } = await request.json();
          const said = note === undefined ? "" : ` note ${note}`;
          return write(`PATCH ${itemId} ×${quantity}${said}`, () =>
            onLine(itemId, (_, line) => {
              line.quantity = quantity;
              if (note !== undefined) line.note = note || null;
            }),
          );
        },
      ),
      http.delete<{ itemId: string }>(
        "*/api/v1/bills/:id/draft/items/:itemId",
        ({ params: { itemId } }) =>
          write(`DELETE ${itemId}`, () =>
            onLine(itemId, (round, line) => {
              round.items = round.items.filter((one) => one !== line);
              if (round.items.length === 0) bill.rounds = bill.rounds.filter((r) => r !== round);
            }),
          ),
      ),
      http.post<{ id: string }>("*/api/v1/rounds/:id/send", ({ request, params: { id } }) => {
        const key = request.headers.get("idempotency-key")!;
        sendKeys.push(key);
        return write(`POST ${id}/send`, () => once(key, () => send(id)));
      }),
      http.post<{ id: string }>("*/api/v1/tickets/:id/served", ({ request, params: { id } }) => {
        received.push(`POST ${id}/served`);
        const { answer: fate } = next;
        next.answer = null;
        if (fate === "unmade") return HttpResponse.error();
        const made = once(request.headers.get("idempotency-key")!, () => markServed(id));
        return fate === "lost" ? HttpResponse.error() : made;
      }),
      http.post<{ id: string }>("*/api/v1/rounds/:id/edit", ({ params: { id } }) =>
        write(`POST ${id}/edit`, () => {
          const round = bill.rounds.find((one) => one.id === id);
          if (round?.status !== "rejected") {
            return refuse(409, "record_changed", "This record was already handled");
          }
          if (draft()) return refuse(409, "conflict", "Send or clear the current round first");
          round.status = "draft";
          round.version += 1;
          return answer();
        }),
      ),
    ],
  };
}
