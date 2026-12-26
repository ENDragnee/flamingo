import type { AdjustmentKind, ApplyAdjustment, BillPaymentView } from "@waldo/contracts";
import { conditionalUpdate, withTx, type Tx } from "@waldo/db";
import { err, etb, isUuid, newId, ok, santim, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { billLabel } from "../../service";
import { notifier } from "../../staff";
import { needsApproval } from "../domain/approval";
import { billTotals } from "../domain/totals";
import {
  billPaymentView,
  billState,
  readBillPayment,
  replaceParts,
  type BillPaymentRow,
} from "./payment-view";
import { PARTS_PAID } from "./splits";
import {
  assertTaker,
  BILL_NOT_FOUND,
  billChanged,
  CHARGE_PENDING,
  holdersOf,
  lockBill,
  locked,
  mayTake,
  NOT_OWNER,
} from "./shared";

const APPLY = "billing.adjustment.apply";
const APPROVE = "billing.adjustment.approve";
/** `VenueSettings.discountLimit` when the settings row does not exist yet (its column default). */
const DEFAULT_DISCOUNT_LIMIT = 20_000;
const LIVE_PER_LINE = "adjustment_one_live_per_line";

const ADJUSTMENT_NOT_FOUND: DomainError = { code: "not_found", message: "No such discount" };
const ALREADY_DECIDED: DomainError = {
  code: "record_changed",
  message: "This discount was already handled",
};
const LINE_TAKEN: DomainError = {
  code: "conflict",
  message: "This item already has a discount or comp. Remove it first",
  details: { reason: "line_adjusted" },
};
const NOT_A_LINE: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "roundItemId", messages: ["This item is not on the bill"] }],
};

const KIND_TEXT: Readonly<Record<AdjustmentKind, string>> = {
  discount_percent: "discount",
  discount_amount: "discount",
  comp: "comp",
};

/** The bill locked and checked for an adjustment change by `ctx.actor` (EPIC-04/D1, D5). */
async function adjustableBill(
  ctx: Ctx,
  tx: Tx,
  billId: string,
  taker: { any: boolean },
): Promise<Result<BillPaymentRow, DomainError>> {
  const owner = await lockBill(tx, billId);
  if (!owner) return err(BILL_NOT_FOUND);
  if (!mayTake(ctx, taker, owner)) return err(NOT_OWNER);
  if (owner.status !== "open") return err(locked("closed"));
  const bill = await readBillPayment(tx, billId);
  // Money is fixed once a part is paid or a charge waits (D2, D5).
  if (bill.parts.some((part) => part.status === "paid")) return err(PARTS_PAID);
  if (bill.parts.some((part) => part.charges.length > 0)) return err(CHARGE_PENDING);
  return ok(bill);
}

/** Who may change adjustments: `billing.adjustment.apply` on a bill they may take payment on. */
function assertApplier(ctx: Ctx): { any: boolean } {
  if (!ctx.access.can(ctx.actor, APPROVE)) ctx.access.assert(ctx.actor, APPLY);
  if (ctx.access.can(ctx.actor, "billing.payment.take-any")) return { any: true };
  return assertTaker(ctx);
}

function auditLabel(bill: BillPaymentRow, kind: AdjustmentKind): string {
  return `${billLabel(bill)} ${KIND_TEXT[kind]}`;
}

async function discountLimit(tx: Tx): Promise<number> {
  const settings = await tx.venueSettings.findUnique({
    where: { id: 1 },
    select: { discountLimit: true },
  });
  return settings?.discountLimit ?? DEFAULT_DISCOUNT_LIMIT;
}

/**
 * Applies a discount (percent in basis points or an amount, on the bill or
 * one line) or a comp (one line), with a reason (EPIC-04/D5). Under the
 * bill's lock, by whoever holds `billing.adjustment.apply` and may take
 * payment on the bill, while no part is paid and no charge waits. When the
 * actor cannot approve and the bill's applied adjustments with this one
 * would come to more than `VenueSettings.discountLimit`, it waits as
 * `pending_approval`: the total is unchanged, payment is locked, and every
 * active account holding `billing.adjustment.approve` gets a
 * `discount_needs_approval` notification. A line takes one live
 * adjustment (`line_adjusted`). The bill's parts are dropped, to be made
 * again at the new total (D3). Audited as `adjustment.applied` or
 * `adjustment.requested`; signals `bill.changed`.
 */
export async function applyAdjustment(
  ctx: Ctx,
  billId: string,
  input: ApplyAdjustment,
): Promise<Result<BillPaymentView, DomainError>> {
  const taker = assertApplier(ctx);
  if (!isUuid(billId)) return err(BILL_NOT_FOUND);
  const roundItemId = input.roundItemId ?? null;
  if (roundItemId !== null && !isUuid(roundItemId)) return err(NOT_A_LINE);
  const value =
    input.kind === "discount_percent"
      ? input.percent
      : input.kind === "discount_amount"
        ? input.amount
        : 0;
  const notices = notifier(ctx);

  let result: Result<BillPaymentView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<BillPaymentView, DomainError>> => {
      const found = await adjustableBill(ctx, tx, billId, taker);
      if (!found.ok) return found;
      const bill = found.value;
      const state = billState(bill);
      if (roundItemId !== null && !state.lines.some((line) => line.id === roundItemId)) {
        return err(NOT_A_LINE);
      }

      const id = newId();
      const candidate = { id, kind: input.kind, value, roundItemId };
      const totals = billTotals(state.lines, [...state.applied, candidate]);
      const amount = totals.amounts.get(id) ?? 0;
      const waits =
        !ctx.access.can(ctx.actor, APPROVE) &&
        needsApproval(totals.discountTotal, await discountLimit(tx));
      const now = ctx.clock.now();
      await tx.adjustment.create({
        data: {
          id,
          billId,
          roundItemId,
          kind: input.kind,
          value,
          amount: waits ? 0 : amount,
          reason: input.reason,
          status: waits ? "pending_approval" : "applied",
          requestedById: ctx.actor.id,
          requestedAt: now,
        },
      });
      await replaceParts(tx, billId);

      const label = billLabel(bill);
      await ctx.audit.inTransaction(tx, {
        action: waits ? "adjustment.requested" : "adjustment.applied",
        target: { type: "adjustment", id, label: auditLabel(bill, input.kind) },
        actor: { id: ctx.actor.id, label: ctx.actor.name },
        before: null,
        after: {
          billId,
          kind: input.kind,
          value,
          amount,
          roundItemId,
          reason: input.reason,
          status: waits ? "pending_approval" : "applied",
        },
        request: ctx.request,
      });
      if (waits) {
        for (const admin of await holdersOf(tx, APPROVE)) {
          await notices.notify(tx, {
            recipientId: admin.id,
            kind: "discount_needs_approval",
            title: `${label}: ${etb(santim(amount))} ${KIND_TEXT[input.kind]} waits for approval`,
            body: `${ctx.actor.name}: ${input.reason}`,
            href: `/floor/bills/${billId}`,
            entityType: "adjustment",
            entityId: id,
          });
        }
      }
      billChanged(ctx, billId);
      return ok(billPaymentView(await readBillPayment(tx, billId)));
    });
  } catch (error) {
    if (isUniqueViolation(error, LIVE_PER_LINE)) return err(LINE_TAKEN);
    throw error;
  }
  if (result.ok) await notices.cleared();
  return result;
}

/**
 * Admin's decision on an adjustment waiting for approval (EPIC-04/D5): a
 * conditional update `pending_approval → applied` or `→ declined` with
 * `decidedById` and `decidedAt`, so of two admins deciding at once one
 * wins and the other gets `record_changed`. Approving takes the amount off
 * the bill as it is now. The notification is dismissed for every admin.
 * Audited as `adjustment.approved` or `adjustment.declined`; signals
 * `bill.changed`.
 */
export async function decideAdjustment(
  ctx: Ctx,
  id: string,
  decision: "approve" | "decline",
): Promise<Result<BillPaymentView, DomainError>> {
  ctx.access.assert(ctx.actor, APPROVE);
  if (!isUuid(id)) return err(ADJUSTMENT_NOT_FOUND);
  const notices = notifier(ctx);

  const result = await withTx(ctx.db, async (tx): Promise<Result<BillPaymentView, DomainError>> => {
    const adjustment = await tx.adjustment.findUnique({
      where: { id },
      select: { billId: true, kind: true },
    });
    if (!adjustment) return err(ADJUSTMENT_NOT_FOUND);
    const { billId } = adjustment;
    const found = await adjustableBill(ctx, tx, billId, { any: true });
    if (!found.ok) return found;
    const state = billState(found.value);

    const now = ctx.clock.now();
    const decided = await conditionalUpdate(tx.adjustment, {
      where: { id, status: "pending_approval" },
      data: {
        status: decision === "approve" ? "applied" : "declined",
        decidedById: ctx.actor.id,
        decidedAt: now,
      },
    });
    if (!decided.ok) return err(ALREADY_DECIDED);
    let amount = 0;
    if (decision === "approve") {
      // The amount on the bill as it is now: after the adjustments applied so far.
      const totals = billTotals(state.lines, [...state.applied, decided.value]);
      amount = totals.amounts.get(id) ?? 0;
      await tx.adjustment.update({ where: { id }, data: { amount } });
    }
    await replaceParts(tx, billId);

    await notices.dismiss(tx, {
      kind: "discount_needs_approval",
      entityType: "adjustment",
      entityId: id,
    });
    await ctx.audit.inTransaction(tx, {
      action: decision === "approve" ? "adjustment.approved" : "adjustment.declined",
      target: { type: "adjustment", id, label: auditLabel(found.value, adjustment.kind) },
      actor: { id: ctx.actor.id, label: ctx.actor.name },
      before: { status: "pending_approval" },
      after: {
        billId,
        status: decided.value.status,
        amount,
        reason: decided.value.reason,
      },
      request: ctx.request,
    });
    billChanged(ctx, billId);
    return ok(billPaymentView(await readBillPayment(tx, billId)));
  });
  if (result.ok) await notices.cleared();
  return result;
}

/**
 * Removes an applied or waiting adjustment (EPIC-04/D5) while no part is
 * paid and no charge waits, by whoever may apply on that bill: removing a
 * waiting one is how staff withdraw a request, and its notification is
 * dismissed. Audited as `adjustment.removed`; signals `bill.changed`.
 */
export async function removeAdjustment(
  ctx: Ctx,
  id: string,
): Promise<Result<BillPaymentView, DomainError>> {
  const taker = assertApplier(ctx);
  if (!isUuid(id)) return err(ADJUSTMENT_NOT_FOUND);
  const notices = notifier(ctx);

  const result = await withTx(ctx.db, async (tx): Promise<Result<BillPaymentView, DomainError>> => {
    const adjustment = await tx.adjustment.findUnique({
      where: { id },
      select: { billId: true, kind: true, status: true, amount: true, reason: true },
    });
    if (!adjustment) return err(ADJUSTMENT_NOT_FOUND);
    const { billId } = adjustment;
    const found = await adjustableBill(ctx, tx, billId, taker);
    if (!found.ok) return found;

    const removed = await conditionalUpdate(tx.adjustment, {
      where: { id, status: { in: ["applied", "pending_approval"] } },
      data: { status: "removed" },
    });
    if (!removed.ok) return err(ALREADY_DECIDED);
    await replaceParts(tx, billId);
    await notices.dismiss(tx, {
      kind: "discount_needs_approval",
      entityType: "adjustment",
      entityId: id,
    });
    await ctx.audit.inTransaction(tx, {
      action: "adjustment.removed",
      target: { type: "adjustment", id, label: auditLabel(found.value, adjustment.kind) },
      actor: { id: ctx.actor.id, label: ctx.actor.name },
      before: { status: adjustment.status, amount: adjustment.amount },
      after: { billId, status: "removed", reason: adjustment.reason },
      request: ctx.request,
    });
    billChanged(ctx, billId);
    return ok(billPaymentView(await readBillPayment(tx, billId)));
  });
  if (result.ok) await notices.cleared();
  return result;
}

function isUniqueViolation(error: unknown, index: string): boolean {
  const known = error as { code?: unknown; meta?: unknown; message?: unknown } | null;
  return (
    typeof known === "object" &&
    known !== null &&
    known.code === "P2002" &&
    (JSON.stringify(known.meta ?? {}).includes(index) || String(known.message).includes(index))
  );
}
