import type { GuestCallResult, TableCallView } from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import { conditionalUpdate, Prisma, withTx, type Db, type Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { notifier } from "../../staff";

/**
 * Guest calls (FEATURE-0307, EPIC-03/D7, customer-calls spec): a guest calls
 * from the table's QR page, the call reaches the table's waiter or every
 * signed-in waiter (DEC-0035), and a waiter attends it.
 */

const ATTEND = "service.call.attend";

/** What a guest's call needs: no one is signed in. */
export type GuestCtx = Pick<Ctx, "db" | "clock" | "events" | "cache">;

/** The guest's answer, the same for a new call and a repeat (`table_call_one_open`). */
export const ON_THE_WAY: GuestCallResult = { message: "A waiter is on the way" };

const NO_TABLE: DomainError = { code: "not_found", message: "No such table" };
const NO_CALL: DomainError = { code: "not_found", message: "No such call" };

/** Where a table-call notification takes its waiter: the floor, where the calls list is. */
const CALL_HREF = "/floor";
const ENTITY = "table-call";

const CALL_SELECT = {
  id: true,
  status: true,
  createdAt: true,
  attendedAt: true,
  attendedBy: { select: { id: true, name: true } },
  table: {
    select: {
      id: true,
      label: true,
      section: { select: { name: true } },
      waiter: { select: { id: true, name: true } },
    },
  },
} as const satisfies Prisma.TableCallSelect;
type CallRow = Prisma.TableCallGetPayload<{ select: typeof CALL_SELECT }>;

/**
 * A guest asks for a waiter at the table whose QR code they scanned. An
 * unknown or removed table is `not_found`. A table that already has an open
 * call keeps it (`table_call_one_open`) and the guest gets the same answer,
 * so a second tap makes nothing new. A new call on an assigned table
 * notifies that waiter; every call shows in the shared calls list on `floor`.
 */
export async function callWaiter(
  ctx: GuestCtx,
  qrCode: string,
): Promise<Result<GuestCallResult, DomainError>> {
  const table = await ctx.db.diningTable.findFirst({
    where: { qrCode, removedAt: null },
    select: { id: true, label: true, waiterId: true },
  });
  if (!table) return err(NO_TABLE);

  const notices = notifier(ctx);
  try {
    await withTx(ctx.db, async (tx) => {
      const call = await tx.tableCall.create({
        data: { tableId: table.id, createdAt: ctx.clock.now() },
        select: { id: true },
      });
      if (table.waiterId) {
        await notices.notify(tx, {
          recipientId: table.waiterId,
          kind: "table_call",
          title: `Table ${table.label} is calling`,
          href: CALL_HREF,
          entityType: ENTITY,
          entityId: call.id,
        });
      }
      if (table.waiterId) {
        // The waiter's own topic carries the call, so it is read here.
        const view = toView(
          await tx.tableCall.findUniqueOrThrow({ where: { id: call.id }, select: CALL_SELECT }),
        );
        signalCall(ctx, view);
      } else {
        ctx.events.add("floor", { type: "call.changed", id: call.id });
      }
    });
  } catch (error) {
    if (isUniqueViolation(error, "table_call_one_open")) return ok(ON_THE_WAY);
    throw error;
  }
  await notices.cleared();
  return ok(ON_THE_WAY);
}

/**
 * Every open call, oldest first: the shared calls list every signed-in
 * waiter sees (DEC-0035). Calls on assigned tables are in it too, with
 * their waiter, so any waiter may go.
 */
export async function listOpenCalls(ctx: Ctx): Promise<TableCallView[]> {
  ctx.access.assert(ctx.actor, ATTEND);
  const rows = await ctx.db.tableCall.findMany({
    where: { status: "open" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: CALL_SELECT,
  });
  return rows.map(toView);
}

/**
 * A waiter attends a call: `open → attended` as a conditional update, so of
 * two waiters the second gets "This record was already handled". It
 * dismisses the call's notification, and the call leaves every waiter's
 * list. The screen then opens the table (`call.table.id`).
 */
export async function attendCall(
  ctx: Ctx,
  id: string,
): Promise<Result<TableCallView, DomainError>> {
  ctx.access.assert(ctx.actor, ATTEND);
  if (!isUuid(id)) return err(NO_CALL);

  const notices = notifier(ctx);
  const result = await withTx(ctx.db, async (tx): Promise<Result<CallRow, DomainError>> => {
    const attended = await conditionalUpdate(tx.tableCall, {
      where: { id, status: "open" },
      data: { status: "attended", attendedAt: ctx.clock.now(), attendedById: ctx.actor.id },
      select: { id: true },
    });
    if (!attended.ok) return (await exists(tx, id)) ? attended : err(NO_CALL);
    await notices.dismiss(tx, { kind: "table_call", entityType: ENTITY, entityId: id });
    const call = await tx.tableCall.findUniqueOrThrow({ where: { id }, select: CALL_SELECT });
    signalCall(ctx, toView(call));
    return ok(call);
  });
  if (!result.ok) return result;
  await notices.cleared();
  return ok(toView(result.value));
}

/**
 * `call.changed` on `floor`, and on the table's waiter's own topic when it
 * has one (D9), carrying the call there so the waiter's screen can show it
 * at once; `floor` hears only `{ type, id }`. Added inside the call's
 * transaction, so it is sent once that commits.
 */
function signalCall(ctx: Pick<Ctx, "events">, call: TableCallView): void {
  const event = { type: "call.changed", id: call.id, call } as const;
  ctx.events.add("floor", { type: "call.changed", id: call.id });
  if (call.waiter) ctx.events.add(userTopic(call.waiter.id), event);
}

async function exists(db: Db | Tx, id: string): Promise<boolean> {
  return (await db.tableCall.count({ where: { id } })) > 0;
}

/**
 * True when `error` is the unique violation of the index named `index`.
 * Only that index is mapped; any other database error stays a 500.
 */
function isUniqueViolation(error: unknown, index: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
    return false;
  }
  return JSON.stringify(error.meta ?? {}).includes(index) || error.message.includes(index);
}

function toView(row: CallRow): TableCallView {
  return {
    id: row.id,
    table: { id: row.table.id, label: row.table.label, sectionName: row.table.section.name },
    status: row.status,
    waiter: row.table.waiter,
    createdAt: row.createdAt.toISOString(),
    attendedAt: row.attendedAt?.toISOString() ?? null,
    attendedBy: row.attendedBy,
  };
}
