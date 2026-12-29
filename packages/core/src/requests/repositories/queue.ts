import type { RequestKind, RequestListView } from "@waldo/contracts";
import type { Db, Prisma } from "@waldo/db";
import type { RequestCursorKey } from "../domain/cursor";
import { REQUEST_VIEW_SELECT, type RequestViewRow } from "./shared";

/**
 * The queue's queries (FEATURE-0803, EPIC-08/D9): plain keyset pages on
 * `(status, createdAt)` and `(status, decidedAt)` (D21).
 */

/**
 * One page of `view`: `open` oldest first, by `createdAt` then `id`;
 * `confirmed` and `declined` newest decision first, by `decidedAt` then
 * `id`, both descending. `after` is the last row of the page before; read
 * one row more than the page to know whether another follows.
 */
export function queuePage(
  db: Db,
  query: {
    view: RequestListView;
    kind?: RequestKind | undefined;
    after?: RequestCursorKey | undefined;
    take: number;
  },
): Promise<RequestViewRow[]> {
  const { view, kind, after } = query;
  const open = view === "open";
  const where: Prisma.BookingRequestWhereInput = {
    status: view,
    ...(kind !== undefined && { kind }),
    ...(after &&
      (open
        ? {
            OR: [{ createdAt: { gt: after.at } }, { createdAt: after.at, id: { gt: after.id } }],
          }
        : {
            OR: [{ decidedAt: { lt: after.at } }, { decidedAt: after.at, id: { lt: after.id } }],
          })),
  };
  return db.bookingRequest.findMany({
    where,
    orderBy: open ? [{ createdAt: "asc" }, { id: "asc" }] : [{ decidedAt: "desc" }, { id: "desc" }],
    take: query.take,
    select: REQUEST_VIEW_SELECT,
  });
}

/** The open requests by kind, unpaged, for the chips (D9). */
export async function openCounts(db: Db): Promise<Record<RequestKind, number>> {
  const rows = await db.bookingRequest.groupBy({
    by: ["kind"],
    where: { status: "open" },
    _count: { _all: true },
  });
  const counts: Record<RequestKind, number> = { room: 0, lounge: 0 };
  for (const row of rows) counts[row.kind] = row._count._all;
  return counts;
}
