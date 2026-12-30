import {
  configureApiClient,
  type Bill,
  type BillPart,
  type BillPayment,
  type BusinessDay,
  type Payment,
  type RecordPayment,
  type RoundItem,
  type SplitBill,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { refuse, refuseFields } from "@/shared/testing/refusals";

const CASHIER = { id: "staff-meron", name: "Meron Cashier" };
export const OWNER = { id: "staff-hana", name: "Hana Girma" };

const DAY: BusinessDay = {
  id: "day-1",
  number: 12,
  businessDate: "2026-12-30",
  status: "open",
  openingFloat: 0,
  openedAt: "2026-12-30T06:05:00.000Z",
  openedBy: CASHIER,
};

export const partOf = (
  index: number,
  amountDue: number,
  part: Partial<BillPart> = {},
): BillPart => ({
  id: `part-${index}`,
  index,
  mode: "whole",
  amountDue,
  status: "due",
  paidAt: null,
  lines: [],
  payments: [],
  pendingCharge: null,
  version: 0,
  ...part,
});

/** One open bill of 1,100 ETB with every round served. */
export const billOf = (payment: Partial<BillPayment> = {}): BillPayment => ({
  bill: {
    id: "bill-1",
    number: 1042,
    kind: "table",
    label: "Table 4",
    status: "open",
    owner: OWNER,
  },
  lock: null,
  subtotal: 110_000,
  adjustments: [],
  discountTotal: 0,
  total: 110_000,
  paid: 0,
  due: 110_000,
  tips: 0,
  parts: [partOf(1, 110_000)],
  version: 0,
  ...payment,
});

export const lineOf = (
  id: string,
  itemName: string,
  quantity: number,
  unitPrice: number,
  line: Partial<RoundItem> = {},
): RoundItem => ({
  id,
  menuItemId: `item-${itemName}`,
  serveId: `serve-${itemName}`,
  itemName,
  serveName: "Regular",
  station: "bar",
  unitPrice,
  quantity,
  note: null,
  ticketId: "ticket-1",
  ...line,
});

/** What was served on every bill here: 1,100 ETB. */
export const LINES = [
  lineOf("line-beer", "Beer", 2, 20_000),
  lineOf("line-mojito", "Mojito", 1, 30_000, { note: "No sugar" }),
  lineOf("line-tibs", "Tibs", 1, 40_000),
];

/** The bill as its own route sends it, with one round that was served. */
const billViewOf = ({ bill: { kind, label, ...bill }, total, version }: BillPayment): Bill => ({
  ...bill,
  kind,
  table: kind === "table" ? { id: "table-1", label } : null,
  tabName: kind === "tab" ? label : null,
  openedAt: DAY.openedAt,
  total,
  pendingTotal: 0,
  rounds: [
    {
      id: "round-1",
      billId: bill.id,
      seq: 1,
      status: "served",
      items: LINES,
      tickets: [],
      subtotal: total,
      sentAt: DAY.openedAt,
      decidedAt: DAY.openedAt,
      decidedBy: CASHIER,
      rejectReason: null,
      rejectNote: null,
      version: 0,
    },
  ],
  version,
});

/**
 * The payment routes for component tests, with the server's rules (EPIC-04/D2
 * to D4). `next` changes how the next payment or split goes: `lost` makes it and loses the
 * answer, `unmade` never reaches the server.
 */
export function createPaymentHandlers(...start: BillPayment[]) {
  configureApiClient("http://localhost/api/v1");
  const bills = structuredClone(start.length > 0 ? start : [billOf()]);
  const received: { partId: string; body: RecordPayment; key: string | null }[] = [];
  const splits: { body: SplitBill; key: string | null }[] = [];
  const answers = new Map<string, () => Response>();
  const next: { answer: "lost" | "unmade" | null } = { answer: null };
  const venue = { dayOpen: true, cardProvider: false };

  const pay = (partId: string, body: RecordPayment): Response => {
    const view = bills.find(({ parts }) => parts.some(({ id }) => id === partId));
    const part = view?.parts.find(({ id }) => id === partId);
    if (!view || !part) return refuse(404, "not_found", "No such part");
    if (part.status === "paid") return refuse(409, "record_changed", "This part was already paid");
    if (view.lock) return refuse(409, "conflict", "Payment is locked", { reason: view.lock });
    if (body.entry === "pos" && venue.cardProvider && !body.reason) {
      return refuseFields(422, "validation", "Some fields are not valid", {
        reason: "Card is charged through the provider. Say why it is typed in instead",
      });
    }
    const at = new Date().toISOString();
    const payment: Payment = {
      id: `payment-${partId}`,
      method: body.method,
      entry: body.entry,
      amount: part.amountDue,
      tip: body.tip ?? 0,
      reference: body.entry === "counter" ? null : body.reference,
      manualReason: body.entry === "counter" ? null : (body.reason ?? null),
      isOverpayment: false,
      takenBy: CASHIER,
      at,
      reviewedBy: null,
      reviewedAt: null,
    };
    Object.assign(part, {
      status: "paid",
      paidAt: at,
      payments: part.amountDue > 0 ? [payment] : [],
    });
    view.paid += part.amountDue;
    view.due -= part.amountDue;
    view.tips += payment.tip;
    if (view.parts.every(({ status }) => status === "paid")) {
      view.bill.status = "paid";
      view.lock = "closed";
    }
    return HttpResponse.json({ data: view }, { status: 201 });
  };

  /** Each split makes new parts, with ids no part had before. */
  let made = 0;
  const split = (billId: string, body: SplitBill): Response => {
    const view = bills.find(({ bill }) => bill.id === billId);
    if (!view) return refuse(404, "not_found", "No such bill");
    if (view.lock) return refuse(409, "conflict", "Payment is locked", { reason: view.lock });
    if (view.parts.some(({ status }) => status === "paid")) {
      return refuse(
        409,
        "conflict",
        "Part of this bill is paid, so its split can no longer change",
        { reason: "bill_paying" },
      );
    }
    let parts: Pick<BillPart, "amountDue" | "lines">[];
    if (body.mode === "whole") {
      parts = [{ amountDue: view.total, lines: [] }];
    } else if (body.mode === "even") {
      const each = Math.floor(view.total / body.parts);
      parts = Array.from({ length: body.parts }, (_, i) => ({
        amountDue: i === 0 ? view.total - each * (body.parts - 1) : each,
        lines: [],
      }));
    } else {
      parts = body.parts.map(({ lines }) => ({
        lines,
        amountDue: lines.reduce(
          (sum, { roundItemId, quantity }) =>
            sum + quantity * LINES.find(({ id }) => id === roundItemId)!.unitPrice,
          0,
        ),
      }));
    }
    made += 1;
    view.parts = parts.map((part, i) =>
      partOf(i + 1, part.amountDue, {
        id: `split-${made}-part-${i + 1}`,
        mode: body.mode,
        lines: part.lines,
      }),
    );
    return HttpResponse.json({ data: view });
  };

  /** Answers a write under its key: the first answer to a key is every later one's too. */
  const answer = (key: string | null, write: () => Response): Response => {
    const { answer: fate } = next;
    next.answer = null;
    if (fate === "unmade") return HttpResponse.error();
    const response = answers.get(key!)?.() ?? write();
    const copy = response.clone();
    answers.set(key!, () => copy.clone());
    return fate === "lost" ? HttpResponse.error() : response;
  };

  return {
    bills,
    received,
    splits,
    next,
    venue,
    handlers: [
      http.get("*/api/v1/day", () => HttpResponse.json({ data: venue.dayOpen ? DAY : null })),
      http.get("*/api/v1/day/close", () =>
        venue.dayOpen
          ? HttpResponse.json({
              data: {
                day: DAY,
                openBills: bills
                  .filter(({ bill }) => bill.status === "open")
                  .map(({ bill: { id, number, kind, label, owner }, total }) => ({
                    id,
                    number,
                    kind,
                    label,
                    owner,
                    total,
                  })),
                totals: [],
                expectedCash: 0,
              },
            })
          : refuse(409, "conflict", "No business day is open", { reason: "day_not_open" }),
      ),
      http.get<{ id: string }>("*/api/v1/bills/:id/payment", ({ params: { id } }) => {
        const view = bills.find(({ bill }) => bill.id === id);
        return view ? HttpResponse.json({ data: view }) : refuse(404, "not_found", "No such bill");
      }),
      http.post<{ id: string }, RecordPayment>(
        "*/api/v1/bill-parts/:id/payments",
        async ({ request, params: { id } }) => {
          const key = request.headers.get("idempotency-key");
          const body = await request.json();
          received.push({ partId: id, body, key });
          return answer(key, () => pay(id, body));
        },
      ),
      http.get<{ id: string }>("*/api/v1/bills/:id", ({ params: { id } }) => {
        const view = bills.find(({ bill }) => bill.id === id);
        return view
          ? HttpResponse.json({ data: billViewOf(view) })
          : refuse(404, "not_found", "No such bill");
      }),
      http.post<{ id: string }, SplitBill>(
        "*/api/v1/bills/:id/split",
        async ({ request, params: { id } }) => {
          const key = request.headers.get("idempotency-key");
          const body = await request.json();
          splits.push({ body, key });
          return answer(key, () => split(id, body));
        },
      ),
    ],
  };
}
