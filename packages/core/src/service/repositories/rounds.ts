import type { RejectRound } from "@waldo/contracts";
import { conditionalUpdate, type Db, type Tx } from "@waldo/db";
import { newId } from "@waldo/shared";
import { BILL_OF_ROUND, ROUND_SELECT, type RoundRow } from "./bills";

type Station = "bar" | "kitchen";

/** Every pending round with its bill, oldest `sentAt` first. Uses `Round(status, sentAt)`. */
export async function pendingRoundsWithBill(db: Db | Tx) {
  return db.round.findMany({
    where: { status: "pending" },
    select: { ...ROUND_SELECT, bill: { select: BILL_OF_ROUND } },
    orderBy: [{ sentAt: "asc" }, { id: "asc" }],
  });
}

export function findRoundRow(tx: Tx, id: string): Promise<RoundRow> {
  return tx.round.findUniqueOrThrow({ where: { id }, select: ROUND_SELECT });
}

/** The round's bill, or `null` when there is no such round. */
export async function findRoundBill(tx: Tx, id: string) {
  return tx.round.findUnique({ where: { id }, select: { billId: true } });
}

/** Whether a round with this id exists. */
export async function roundExists(tx: Tx, id: string): Promise<boolean> {
  return (await tx.round.count({ where: { id } })) !== 0;
}

/** Whether the round is (still) a draft. */
export async function isDraftRound(tx: Tx, id: string): Promise<boolean> {
  return (await tx.round.count({ where: { id, status: "draft" } })) > 0;
}

/** `pending → approved`; `RECORD_CHANGED` when the round is no longer pending. */
export function markApproved(tx: Tx, id: string, decidedAt: Date, decidedById: string) {
  return conditionalUpdate(tx.round, {
    where: { id, status: "pending" },
    data: {
      status: "approved",
      decidedAt,
      decidedById,
      version: { increment: 1 },
    },
  });
}

/** `pending → rejected`; `RECORD_CHANGED` when the round is no longer pending. */
export function markRejected(
  tx: Tx,
  id: string,
  rejection: {
    rejectReason: RejectRound["reason"];
    rejectNote: string | null;
    decidedAt: Date;
    decidedById: string;
  },
) {
  return conditionalUpdate(tx.round, {
    where: { id, status: "pending" },
    data: {
      status: "rejected",
      rejectReason: rejection.rejectReason,
      rejectNote: rejection.rejectNote,
      decidedAt: rejection.decidedAt,
      decidedById: rejection.decidedById,
      version: { increment: 1 },
    },
  });
}

/** `draft → pending`, clearing an earlier decision; `RECORD_CHANGED` when it is no longer a draft. */
export function markSent(tx: Tx, id: string, sentAt: Date) {
  return conditionalUpdate(tx.round, {
    where: { id, status: "draft" },
    data: {
      status: "pending",
      sentAt,
      // A round sent again after a rejection waits for a new decision.
      decidedAt: null,
      decidedById: null,
      rejectReason: null,
      rejectNote: null,
      version: { increment: 1 },
    },
  });
}

/** `rejected → draft`; `RECORD_CHANGED` when the round is no longer rejected. */
export function markEditing(tx: Tx, id: string) {
  return conditionalUpdate(tx.round, {
    where: { id, status: "rejected" },
    data: { status: "draft", version: { increment: 1 } },
  });
}

export async function findDraftRound(tx: Tx, billId: string) {
  return tx.round.findFirst({
    where: { billId, status: "draft" },
    select: { id: true },
  });
}

/** The bill's last round's `seq`, or `null` when it has none. */
export async function findLastRound(tx: Tx, billId: string) {
  return tx.round.findFirst({
    where: { billId },
    orderBy: { seq: "desc" },
    select: { seq: true },
  });
}

export function insertRound(
  tx: Tx,
  round: { billId: string; seq: number; createdById: string; createdAt: Date },
): Promise<{ id: string }> {
  return tx.round.create({
    data: {
      id: newId(),
      billId: round.billId,
      seq: round.seq,
      createdById: round.createdById,
      createdAt: round.createdAt,
    },
    select: { id: true },
  });
}

export async function deleteRound(tx: Tx, id: string): Promise<void> {
  await tx.round.delete({ where: { id } });
}

/** A round's lines and their stations, for its tickets. */
export async function roundLines(tx: Tx, roundId: string) {
  return tx.roundItem.findMany({
    where: { roundId },
    select: { id: true, station: true },
  });
}

/** Puts the lines on their ticket. */
export async function assignTicket(tx: Tx, lineIds: string[], ticketId: string): Promise<void> {
  await tx.roundItem.updateMany({
    where: { id: { in: lineIds } },
    data: { ticketId },
  });
}

/** The round's line of this serve with this note, to add to. */
export async function findSameLine(tx: Tx, roundId: string, serveId: string, note: string | null) {
  return tx.roundItem.findFirst({
    where: { roundId, serveId, note },
    select: { id: true },
  });
}

export async function addToLine(tx: Tx, id: string, quantity: number): Promise<void> {
  await tx.roundItem.update({
    where: { id },
    data: { quantity: { increment: quantity } },
  });
}

export async function insertLine(
  tx: Tx,
  line: {
    roundId: string;
    menuItemId: string;
    serveId: string;
    itemName: string;
    serveName: string;
    station: Station;
    unitPrice: number;
    quantity: number;
    note: string | null;
  },
): Promise<void> {
  await tx.roundItem.create({
    data: {
      id: newId(),
      roundId: line.roundId,
      menuItemId: line.menuItemId,
      serveId: line.serveId,
      itemName: line.itemName,
      serveName: line.serveName,
      station: line.station,
      unitPrice: line.unitPrice,
      quantity: line.quantity,
      note: line.note,
    },
  });
}

/** A line of the bill, with its round's status. */
export async function findBillLine(tx: Tx, billId: string, lineId: string) {
  return tx.roundItem.findFirst({
    where: { id: lineId, round: { billId } },
    select: { roundId: true, round: { select: { status: true } } },
  });
}

export async function updateLine(
  tx: Tx,
  id: string,
  data: { quantity: number; note?: string | null },
): Promise<void> {
  await tx.roundItem.update({ where: { id }, data });
}

export async function deleteLine(tx: Tx, id: string): Promise<void> {
  await tx.roundItem.delete({ where: { id } });
}

export function countLines(tx: Tx, roundId: string): Promise<number> {
  return tx.roundItem.count({ where: { roundId } });
}

/** A draft's lines with the menu as it is now, for the send check. */
export async function draftLinesWithMenu(tx: Tx, roundId: string) {
  return tx.roundItem.findMany({
    where: { roundId, round: { status: "draft" } },
    select: {
      id: true,
      itemName: true,
      serveName: true,
      station: true,
      unitPrice: true,
      serve: {
        select: {
          id: true,
          name: true,
          price: true,
          retiredAt: true,
          item: { select: { name: true, station: true, soldOutReason: true, hiddenAt: true } },
        },
      },
    },
    orderBy: { id: "asc" },
  });
}

/** Copies the menu's name, serve, station and price onto the line again. */
export async function refreshLine(
  tx: Tx,
  id: string,
  line: { itemName: string; serveName: string; station: Station; unitPrice: number },
): Promise<void> {
  await tx.roundItem.update({
    where: { id },
    data: {
      itemName: line.itemName,
      serveName: line.serveName,
      station: line.station,
      unitPrice: line.unitPrice,
    },
  });
}

/** Deletes the bill's draft round (drafts have no history, EPIC-03/D4). */
export async function deleteDraftRounds(tx: Tx, billId: string): Promise<void> {
  await tx.round.deleteMany({ where: { billId, status: "draft" } });
}

/** Moves the bill's pending rounds to `rejected` with reason `other` and `note`. */
export function rejectPendingRounds(
  tx: Tx,
  billId: string,
  rejection: { rejectNote: string; decidedAt: Date; decidedById: string },
): Promise<{ id: string }[]> {
  return tx.round.updateManyAndReturn({
    where: { billId, status: "pending" },
    data: {
      status: "rejected",
      rejectReason: "other",
      rejectNote: rejection.rejectNote,
      decidedAt: rejection.decidedAt,
      decidedById: rejection.decidedById,
      version: { increment: 1 },
    },
    select: { id: true },
  });
}
