import {
  configureApiClient,
  type StockItem,
  type StockItemList,
  type StockMovement,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { changed, refuse } from "@/shared/testing/refusals";

/** A bottle at the bar, well above its low level, "stock-Campari" for Campari. */
export const stockOf = (name: string, over: Partial<StockItem> = {}): StockItem => ({
  id: `stock-${name}`,
  name,
  station: "bar",
  category: "Spirits",
  unit: "ml",
  packSize: 750,
  packLabel: "bottle",
  onHand: 1_500,
  packs: { whole: 2, rest: 0 },
  lowAt: 750,
  lossPercent: 0,
  low: false,
  countNeeded: false,
  countedAt: "2026-12-30T09:00:00.000Z",
  usedToday: 0,
  wasteToday: 0,
  recipeCount: 0,
  archivedAt: null,
  version: 0,
  ...over,
});

/** A movement of an item, "move-7" for 7; the newer, the higher its number. */
export const movementOf = (number: number, over: Partial<StockMovement> = {}): StockMovement => ({
  id: `move-${number}`,
  at: new Date(Date.UTC(2026, 11, 30, 9, number)).toISOString(),
  kind: "receive",
  quantity: 750,
  balanceAfter: 750 * number,
  reason: null,
  ticket: null,
  actor: { id: "staff-1", name: "Selam" },
  businessDate: "2026-12-30",
  ...over,
});

/** The size of a page of history (EPIC-09/D14). */
const PAGE = 50;

export const OPEN_DAY = { businessDate: "2026-12-31", open: true };

const listOf = (items: readonly StockItem[], day: StockItemList["day"]) =>
  HttpResponse.json({
    data: {
      day,
      neverCounted: items.filter(({ countedAt }) => countedAt === null).length,
      items,
    },
  });

/** The stock list (EPIC-09/D14), for component tests. It answers `items` in the order given. */
export function createStockApi(items: readonly StockItem[], day: StockItemList["day"] = OPEN_DAY) {
  configureApiClient("http://localhost/api/v1");
  return [http.get("*/api/v1/stock/items", () => listOf(items, day))];
}

const KINDS: Record<string, StockMovement["kind"]> = {
  waste: "waste",
  receipts: "receive",
  counts: "count_adjust",
};

interface SentWrite {
  /** "waste", "receipts", "counts", "archive", "restore", "create" or "edit". */
  what: string;
  key: string | null;
  body: Record<string, unknown>;
}

/**
 * The stock with its writes (EPIC-09/D12, D13). `sent` has every write asked
 * for, and `refusals` what the next ones answer instead of being done; `item`
 * reads one, and `change` and `move` are someone else's hand. `history` has
 * the movements of every item, newest first, and grows with each write.
 */
export function createStockBook(
  start: readonly StockItem[],
  history: Record<string, StockMovement[]> = {},
) {
  configureApiClient("http://localhost/api/v1");
  let items = [...start];
  const sent: SentWrite[] = [];
  const refusals: (() => Response)[] = [];
  const item = (name: string) => items.find((one) => one.name === name)!;
  const change = (name: string, over: Partial<StockItem>) => {
    items = items.map((one) => {
      if (one.name !== name) return one;
      const next = { ...one, ...over };
      const { onHand, packSize } = next;
      return {
        ...next,
        low: onHand <= next.lowAt,
        countNeeded: onHand < 0,
        packs:
          packSize === null || onHand < 0
            ? null
            : { whole: Math.floor(onHand / packSize), rest: onHand % packSize },
      };
    });
  };

  /** Adds what a write moved to the item's history. */
  const record = (name: string, over: Partial<StockMovement>) => {
    const rows = (history[name] ??= []);
    rows.unshift(movementOf(rows.length + 1, { balanceAfter: item(name).onHand, ...over }));
  };
  /** A ticket or someone else uses `quantity` of an item. */
  const move = (name: string, quantity: number) => {
    change(name, { onHand: item(name).onHand - quantity });
    record(name, { kind: "consume", quantity: -quantity });
  };

  const write = (
    what: string,
    done: (one: StockItem, body: Record<string, never>) => Partial<StockItem>,
  ) =>
    async function answer({ request, params }: { request: Request; params: { id?: unknown } }) {
      const body = (await request.json()) as Record<string, never>;
      sent.push({ what, key: request.headers.get("idempotency-key"), body });
      const refusal = refusals.shift();
      if (refusal) return refusal();
      const one = items.find(({ id }) => id === params.id)!;
      if ("version" in body && body["version"] !== one.version) return changed();
      change(one.name, done(one, body));
      const now = items.find(({ id }) => id === one.id)!;
      if (now.onHand !== one.onHand) {
        record(one.name, {
          kind: KINDS[what]!,
          quantity: now.onHand - one.onHand,
          reason: body["reason"] ?? body["note"] ?? null,
        });
      }
      return HttpResponse.json({ data: items.find(({ id }) => id === one.id) });
    };
  const units = (one: StockItem, body: { quantity?: number; in?: string }) =>
    body.quantity! * (body.in === "packs" ? one.packSize! : 1);

  const handlers = [
    http.get("*/api/v1/stock/items", ({ request }) => {
      const archived = new URL(request.url).searchParams.get("archived") === "true";
      return listOf(
        items.filter(({ archivedAt }) => (archivedAt !== null) === archived),
        OPEN_DAY,
      );
    }),
    http.get("*/api/v1/stock/items/:id", ({ params }) => {
      const one = items.find(({ id }) => id === params["id"]);
      return one
        ? HttpResponse.json({ data: one })
        : refuse(404, "not_found", "No such stock item");
    }),
    http.get("*/api/v1/stock/items/:id/movements", ({ request, params }) => {
      const query = new URL(request.url).searchParams;
      const kinds = query.get("kinds")?.split(",");
      const name = items.find(({ id }) => id === params["id"])!.name;
      const rows = (history[name] ?? []).filter(({ kind }) => !kinds || kinds.includes(kind));
      // The cursor is the last row of the page before, as in the API: rows added since move nothing.
      const from = rows.findIndex(({ id }) => id === query.get("cursor")) + 1;
      const more = rows.length > from + PAGE;
      return HttpResponse.json({
        data: {
          movements: rows.slice(from, from + PAGE),
          nextCursor: more ? rows[from + PAGE - 1]!.id : null,
        },
      });
    }),
    http.post("*/api/v1/stock/items", async ({ request }) => {
      const body = (await request.json()) as Partial<StockItem> & { name: string };
      sent.push({ what: "create", key: request.headers.get("idempotency-key"), body });
      const refusal = refusals.shift();
      if (refusal) return refusal();
      const made = stockOf(body.name, {
        ...body,
        onHand: 0,
        packs: body.packSize ? { whole: 0, rest: 0 } : null,
        low: true,
        countedAt: null,
      });
      items = [made, ...items];
      return HttpResponse.json({ data: made }, { status: 201 });
    }),
    http.patch(
      "*/api/v1/stock/items/:id",
      write("edit", (one, { version: _version, ...body }) => ({
        ...body,
        version: one.version + 1,
      })),
    ),
    http.post(
      "*/api/v1/stock/items/:id/waste",
      write("waste", (one, body) => ({ onHand: one.onHand - units(one, body) })),
    ),
    http.post(
      "*/api/v1/stock/items/:id/receipts",
      write("receipts", (one, body) => ({ onHand: one.onHand + units(one, body) })),
    ),
    http.post(
      "*/api/v1/stock/items/:id/counts",
      write("counts", (one, body) => ({
        onHand: body["counted"],
        countedAt: "2026-12-31T09:30:00.000Z",
        version: one.version + 1,
      })),
    ),
    http.post(
      "*/api/v1/stock/items/:id/archive",
      write("archive", (one) => ({
        archivedAt: "2026-12-31T09:30:00.000Z",
        version: one.version + 1,
      })),
    ),
    http.post(
      "*/api/v1/stock/items/:id/restore",
      write("restore", (one) => ({ archivedAt: null, version: one.version + 1 })),
    ),
  ];
  return { handlers, sent, refusals, item, change, move };
}
