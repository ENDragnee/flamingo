import type { BillView, RoundView } from "@waldo/contracts";
import type { Db, Prisma, Tx } from "@waldo/db";

/** A round with its lines, as every screen shows it. */
export const ROUND_SELECT = {
  id: true,
  billId: true,
  seq: true,
  status: true,
  sentAt: true,
  decidedAt: true,
  decidedBy: { select: { id: true, name: true } },
  rejectReason: true,
  rejectNote: true,
  version: true,
  items: {
    select: {
      id: true,
      menuItemId: true,
      serveId: true,
      itemName: true,
      serveName: true,
      station: true,
      unitPrice: true,
      quantity: true,
      note: true,
      ticketId: true,
    },
    // Ids are UUIDv7, so this is the order the lines were added in.
    orderBy: { id: "asc" },
  },
} as const satisfies Prisma.RoundSelect;
export type RoundRow = Prisma.RoundGetPayload<{ select: typeof ROUND_SELECT }>;

export const BILL_SELECT = {
  id: true,
  number: true,
  kind: true,
  status: true,
  tabName: true,
  openedAt: true,
  version: true,
  table: { select: { id: true, label: true } },
  owner: { select: { id: true, name: true } },
  rounds: { select: ROUND_SELECT, orderBy: { seq: "asc" } },
} as const satisfies Prisma.BillSelect;
type BillRow = Prisma.BillGetPayload<{ select: typeof BILL_SELECT }>;

/** Σ unitPrice × quantity of the round's lines, in santim. */
export function subtotalOf(round: { items: { unitPrice: number; quantity: number }[] }): number {
  return round.items.reduce((total, line) => total + line.unitPrice * line.quantity, 0);
}

export function roundView(round: RoundRow): RoundView {
  return {
    id: round.id,
    billId: round.billId,
    seq: round.seq,
    status: round.status,
    items: round.items,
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
  return billView(await db.bill.findUniqueOrThrow({ where: { id }, select: BILL_SELECT }));
}
