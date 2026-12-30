import type { BillView, RoundView } from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import { ticketLabel } from "../domain/tickets";
import { subtotalOf } from "../domain/totals";
import { findBillRow, type BillRow, type RoundRow } from "../repositories/bills";

export function roundView(round: RoundRow): RoundView {
  return {
    id: round.id,
    billId: round.billId,
    seq: round.seq,
    status: round.status,
    items: round.items,
    tickets: round.tickets.map((ticket) => ({
      id: ticket.id,
      station: ticket.station,
      label: ticketLabel(ticket.station, ticket.number),
      status: ticket.status,
      readyAt: ticket.readyAt?.toISOString() ?? null,
      servedAt: ticket.servedAt?.toISOString() ?? null,
    })),
    subtotal: subtotalOf(round),
    sentAt: round.sentAt?.toISOString() ?? null,
    decidedAt: round.decidedAt?.toISOString() ?? null,
    decidedBy: round.decidedBy,
    rejectReason: round.rejectReason,
    rejectNote: round.rejectNote,
    version: round.version,
  };
}

/**
 * The bill as its screen shows it (D10): `total` is the approved and served
 * rounds (D8), `pendingTotal` the rounds waiting for the cashier ("Not yet
 * approved").
 */
export function billView(bill: BillRow): BillView {
  const rounds = bill.rounds.map(roundView);
  const totalOf = (statuses: RoundView["status"][]) =>
    rounds
      .filter((round) => statuses.includes(round.status))
      .reduce((total, round) => total + round.subtotal, 0);
  return {
    id: bill.id,
    number: bill.number,
    kind: bill.kind,
    status: bill.status,
    table: bill.table,
    tabName: bill.tabName,
    owner: bill.owner,
    openedAt: bill.openedAt.toISOString(),
    total: totalOf(["approved", "served"]),
    pendingTotal: totalOf(["pending"]),
    rounds,
    version: bill.version,
  };
}

export async function readBill(db: Db | Tx, id: string): Promise<BillView> {
  return billView(await findBillRow(db, id));
}
