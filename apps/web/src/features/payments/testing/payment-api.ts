import {
  configureApiClient,
  type Adjustment,
  type ApplyAdjustment,
  type Bill,
  type BillPart,
  type BillPayment,
  type BusinessDay,
  type Charge,
  type Payment,
  type RecordPayment,
  type RoomCharge,
  type RoundItem,
  type SplitBill,
  type StartCharge,
  type VoidBill,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { refuse, refuseFields } from "@/shared/testing/refusals";

export const ADMIN = { id: "staff-sara", name: "Sara Admin" };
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

/** 300 ETB off the whole bill, asked for by the cashier and waiting for admin. */
export const waitingOf = (adjustment: Partial<Adjustment> = {}): Adjustment => ({
  id: "adjustment-waiting",
  kind: "discount_amount",
  value: 30_000,
  amount: 0,
  roundItemId: null,
  reason: "Group booking",
  status: "pending_approval",
  requestedBy: CASHIER,
  requestedAt: "2026-12-30T09:00:00.000Z",
  decidedBy: null,
  decidedAt: null,
  ...adjustment,
});

/** A Telebirr charge of 1,100 ETB on the first part, waiting for the guest. */
export const chargeOf = (charge: Partial<Charge> = {}): Charge => ({
  id: "charge-1",
  billPartId: "part-1",
  method: "telebirr",
  provider: "simulated",
  amount: 110_000,
  tip: 0,
  phoneMasked: "09•••••678",
  status: "pending",
  failure: null,
  action: { kind: "ussd_push" },
  providerRef: null,
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 90_000).toISOString(),
  settledAt: null,
  ...charge,
});

/** The rooms with a checked-in guest, whose surnames the API never tells. */
const ROOMS = [
  { roomId: "room-104", number: "104", surname: "Ali" },
  { roomId: "room-201", number: "201", surname: "Bekele" },
];

/** Where the simulated provider's card form is; it never loads. */
export const CARD_FORM = "https://simulated.invalid/card/SIM-1";

/** What the bill says of a charge that waits on one of its parts. */
export const pendingOf = ({ id, method, amount, expiresAt }: Charge) => ({
  id,
  method,
  amount,
  expiresAt,
});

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

/** What the guest must do for each method, as the simulated provider answers. */
const ACTION = {
  telebirr: { kind: "ussd_push" },
  cbe_birr: { kind: "otp", length: 6 },
  card: { kind: "redirect", url: CARD_FORM },
} as const satisfies Record<StartCharge["method"], Charge["action"]>;

/**
 * The payment routes for component tests, with the server's rules (EPIC-04/D2
 * to D6, D8). `next` changes how the next write goes: `lost` makes it and loses the
 * answer, `unmade` never reaches the server.
 */
export function createPaymentHandlers(...start: BillPayment[]) {
  configureApiClient("http://localhost/api/v1");
  const bills = structuredClone(start.length > 0 ? start : [billOf()]);
  const received: { partId: string; body: RecordPayment; key: string | null }[] = [];
  const splits: { body: SplitBill; key: string | null }[] = [];
  const voids: { body: VoidBill; key: string | null }[] = [];
  const adjustments: {
    write: "apply" | "approve" | "decline" | "remove";
    id: string;
    body: ApplyAdjustment | null;
    key: string | null;
  }[] = [];
  const charges: Charge[] = [];
  const started: { partId: string; body: StartCharge; key: string | null }[] = [];
  const codes: { chargeId: string; code: string; key: string | null }[] = [];
  const cancels: { chargeId: string; key: string | null }[] = [];
  const reads: string[] = [];
  const roomCharges: { partId: string; body: RoomCharge; key: string | null }[] = [];
  /** The inn as the API sees it now. `blocked`: seconds a room stays refused, by its id. */
  const inn = {
    on: true,
    rooms: structuredClone(ROOMS),
    blocked: {} as Record<string, number>,
    reads: 0,
  };
  const answers = new Map<string, () => Response>();
  const next: { answer: "lost" | "unmade" | null } = { answer: null };
  const venue = {
    dayOpen: true,
    cardProvider: false,
    discountLimit: 20_000,
    /** `off`: no provider for the method. `unreachable`: the charge comes back failed. */
    /** The guest pays just before the next cancel. */
    tooLate: false,
    provider: "up" as "up" | "off" | "unreachable",
  };

  const pay = (partId: string, body: RecordPayment): Response => {
    const view = bills.find(({ parts }) => parts.some(({ id }) => id === partId));
    const part = view?.parts.find(({ id }) => id === partId);
    if (!view || !part) return refuse(404, "not_found", "No such part");
    if (part.status === "paid") return refuse(409, "record_changed", "This part was already paid");
    if (view.lock) return refuse(409, "conflict", "Payment is locked", { reason: view.lock });
    if (part.pendingCharge) return chargeWaits();
    if (body.entry === "pos" && venue.cardProvider && !body.reason) {
      return refuseFields(422, "validation", "Some fields are not valid", {
        reason: "Card is charged through the provider. Say why it is typed in instead",
      });
    }
    payPart(view, part, {
      method: body.method,
      entry: body.entry,
      tip: body.tip ?? 0,
      reference: body.entry === "counter" ? null : body.reference,
      manualReason: body.entry === "counter" ? null : (body.reason ?? null),
    });
    return HttpResponse.json({ data: view }, { status: 201 });
  };

  /** What the guard answers for a permission nobody holds while its module is off. */
  const innOff = () => refuse(403, "forbidden", "You do not have permission to do this");

  /** Charges a part to a room as the API does, checks in its order (EPIC-06/D19). */
  const chargeRoom = (partId: string, body: RoomCharge): Response => {
    if (!inn.on) return innOff();
    const retryAfter = inn.blocked[body.roomId];
    if (retryAfter) {
      return refuse(
        429,
        "rate_limited",
        "Too many wrong surnames for this room. Try again later or ask front desk.",
        { retryAfter },
      );
    }
    const place = placeOf(partId);
    if (!place) return refuse(404, "not_found", "No such part");
    const { view, part } = place;
    if (view.lock) return refuse(409, "conflict", "Payment is locked", { reason: view.lock });
    if (part.status === "paid") return refuse(409, "record_changed", "This part was already paid");
    if (part.pendingCharge) return chargeWaits();
    const stay = inn.rooms.find(({ roomId }) => roomId === body.roomId);
    if (!stay) {
      return refuse(409, "conflict", "No guest is checked in to that room", {
        reason: "room_not_occupied",
      });
    }
    if (body.surname.trim().toLowerCase() !== stay.surname.toLowerCase()) {
      return refuseFields(422, "validation", "Some fields are not valid", {
        surname: "That surname does not match the guest in this room.",
      });
    }
    const how = { method: "room", entry: "room_charge", reference: null } as const;
    payPart(view, part, { ...how, tip: body.tip ?? 0, manualReason: null });
    return HttpResponse.json({ data: view }, { status: 201 });
  };

  const chargeWaits = () =>
    refuse(409, "conflict", "A charge is waiting for the guest on this part. Cancel it first", {
      reason: "charge_pending",
    });

  const payPart = (
    view: BillPayment,
    part: BillPart,
    how: Pick<Payment, "method" | "entry" | "tip" | "reference" | "manualReason">,
  ) => {
    const at = new Date().toISOString();
    const payment: Payment = {
      id: `payment-${part.id}`,
      ...how,
      amount: part.amountDue,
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
  };

  const placeOf = (partId: string | null) => {
    const view = bills.find(({ parts }) => parts.some(({ id }) => id === partId));
    const part = view?.parts.find(({ id }) => id === partId);
    return view && part ? { view, part } : null;
  };

  /** What the provider confirms: a success pays the part, anything else leaves it due. */
  const settle = (chargeId: string, end: Partial<Charge> & Pick<Charge, "status">) => {
    const charge = charges.find(({ id }) => id === chargeId)!;
    const paid = end.status === "succeeded";
    Object.assign(charge, { action: null, providerRef: paid ? `SIM-${chargeId}` : null }, end);
    const place = placeOf(charge.billPartId);
    if (!place) return;
    place.part.pendingCharge = null;
    if (paid) {
      const { method, tip, providerRef: reference } = charge;
      const how = { method, entry: "gateway", tip, reference, manualReason: null } as const;
      payPart(place.view, place.part, how);
    }
  };

  /** Starts a charge as the API does, for any device. */
  const charge = (partId: string, body: StartCharge): Response => {
    const place = placeOf(partId);
    if (!place) return refuse(404, "not_found", "No such part");
    const { view, part } = place;
    if (part.status === "paid") return refuse(409, "record_changed", "This part was already paid");
    if (view.lock) return refuse(409, "conflict", "Payment is locked", { reason: view.lock });
    if (part.pendingCharge) return chargeWaits();
    if (body.method === "card" && body.phone !== undefined) {
      return refuseFields(422, "validation", "Some fields are not valid", {
        phone: "A card takes no phone number",
      });
    }
    if (venue.provider === "off") {
      return refuse(
        503,
        "unavailable",
        body.method === "card"
          ? "Card payment through the provider is not available now. Enter the POS approval reference"
          : "Mobile payment is not available now. Record it by hand with a reference",
        { reason: "provider_unavailable" },
      );
    }
    const made = chargeOf({
      id: `charge-${charges.length + 1}`,
      billPartId: partId,
      method: body.method,
      amount: part.amountDue + (body.tip ?? 0),
      tip: body.tip ?? 0,
      phoneMasked: body.phone ? `09•••••${body.phone.slice(-3)}` : null,
      action: ACTION[body.method],
    });
    charges.push(made);
    part.pendingCharge = pendingOf(made);
    if (venue.provider === "unreachable") {
      settle(made.id, { status: "failed", failure: "provider_unavailable" });
    }
    return HttpResponse.json({ data: made }, { status: 201 });
  };

  /** A write on a charge that waits. */
  const onWaiting = (chargeId: string, write: () => Response | void): Response => {
    const found = charges.find(({ id }) => id === chargeId);
    if (!found) return refuse(404, "not_found", "No such charge");
    if (found.status !== "pending") {
      return refuse(409, "record_changed", "This charge is no longer waiting for the guest");
    }
    return write() ?? HttpResponse.json({ data: found });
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

  /** The bill after its discounts changed: worked out again, and with no parts until it is read. */
  const adjusted = (view: BillPayment, status: number): Response => {
    let left = view.subtotal;
    for (const adjustment of view.adjustments) {
      if (adjustment.status !== "applied") continue;
      const line = LINES.find(({ id }) => id === adjustment.roundItemId);
      const base = line ? line.unitPrice * line.quantity : left;
      const amount = {
        comp: base,
        discount_amount: adjustment.value,
        discount_percent: Math.round((base * adjustment.value) / 10_000),
      }[adjustment.kind];
      adjustment.amount = Math.min(amount, base);
      left -= adjustment.amount;
    }
    view.total = left;
    view.due = left;
    view.discountTotal = view.subtotal - left;
    view.parts = [];
    const waits = view.adjustments.some((one) => one.status === "pending_approval");
    if (view.lock === null || view.lock === "adjustment_pending") {
      view.lock = waits ? "adjustment_pending" : null;
    }
    return HttpResponse.json({ data: view }, { status });
  };

  /** Why the bill's discounts can't change, if they can't. */
  const fixed = (view: BillPayment): Response | null => {
    if (view.bill.status !== "open") {
      return refuse(409, "conflict", "This bill is closed", { reason: "closed" });
    }
    return view.parts.some(({ status }) => status === "paid")
      ? refuse(409, "conflict", "Part of this bill is paid", { reason: "bill_paying" })
      : null;
  };

  let asked = 0;
  const apply = (billId: string, body: ApplyAdjustment): Response => {
    const view = bills.find(({ bill }) => bill.id === billId);
    if (!view) return refuse(404, "not_found", "No such bill");
    const refused = fixed(view);
    if (refused) return refused;
    const roundItemId = body.roundItemId ?? null;
    if (roundItemId && view.adjustments.some((one) => one.roundItemId === roundItemId)) {
      return refuse(409, "conflict", "This item already has a discount or comp. Remove it first", {
        reason: "line_adjusted",
      });
    }
    asked += 1;
    const adjustment = waitingOf({
      id: `adjustment-${asked}`,
      kind: body.kind,
      value:
        body.kind === "discount_percent"
          ? body.percent
          : body.kind === "discount_amount"
            ? body.amount
            : 0,
      roundItemId,
      reason: body.reason,
      status: "applied",
    });
    view.adjustments.push(adjustment);
    adjusted(view, 201);
    if (view.discountTotal > venue.discountLimit) {
      Object.assign(adjustment, { status: "pending_approval", amount: 0 });
    }
    return adjusted(view, 201);
  };

  const change = (id: string, write: "approve" | "decline" | "remove"): Response => {
    const view = bills.find((one) => one.adjustments.some((adjustment) => adjustment.id === id));
    const adjustment = view?.adjustments.find((one) => one.id === id);
    if (!view || !adjustment || (write !== "remove" && adjustment.status === "applied")) {
      return refuse(409, "record_changed", "This discount was already handled");
    }
    const refused = fixed(view);
    if (refused) return refused;
    if (write === "approve") {
      Object.assign(adjustment, { status: "applied", decidedBy: ADMIN });
    } else {
      view.adjustments = view.adjustments.filter((one) => one !== adjustment);
    }
    return adjusted(view, 200);
  };

  const voidIt = (billId: string): Response => {
    const view = bills.find(({ bill }) => bill.id === billId);
    if (!view) return refuse(404, "not_found", "No such bill");
    if (view.bill.status !== "open") {
      return refuse(409, "conflict", "This bill is closed", { reason: "closed" });
    }
    if (view.parts.some(({ payments }) => payments.length > 0)) {
      return refuse(409, "conflict", "This bill has a payment, so it cannot be voided", {
        reason: "bill_has_payments",
      });
    }
    if (view.parts.some(({ pendingCharge }) => pendingCharge)) {
      return refuse(
        409,
        "conflict",
        "A charge is waiting for the guest on this part. Cancel it first",
        { reason: "charge_pending" },
      );
    }
    view.bill.status = "voided";
    Object.assign(view, { lock: "closed", parts: [] });
    return HttpResponse.json({ data: view });
  };

  /** Reading an open bill makes its one part when it has none (EPIC-04/D3). */
  const read = (view: BillPayment): Response => {
    if (view.parts.length === 0 && view.lock === null) {
      made += 1;
      view.parts = [partOf(1, view.total, { id: `whole-${made}` })];
    }
    return HttpResponse.json({ data: view });
  };

  const decisions = (["approve", "decline", "remove"] as const).map((write) => {
    const answerTo = ({ request, id }: { request: Request; id: string }) => {
      const key = request.headers.get("idempotency-key");
      adjustments.push({ write, id, body: null, key });
      return answer(key, () => change(id, write));
    };
    return write === "remove"
      ? http.delete<{ id: string }>("*/api/v1/adjustments/:id", ({ request, params: { id } }) =>
          answerTo({ request, id }),
        )
      : http.post<{ id: string }>(
          `*/api/v1/adjustments/:id/${write}`,
          ({ request, params: { id } }) => answerTo({ request, id }),
        );
  });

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
    voids,
    adjustments,
    /** Another person's change of the discounts, which no request of the screen makes. */
    change,
    charges,
    started,
    codes,
    cancels,
    /** The charges read, one id for each time. */
    reads,
    roomCharges,
    inn,
    /** What another device or the provider does, which no request of the screen makes. */
    charge,
    settle,
    next,
    venue,
    handlers: [
      http.get("*/api/v1/inn/rooms/chargeable", () => {
        inn.reads += 1;
        return inn.on
          ? HttpResponse.json({
              data: inn.rooms.map(({ roomId, number }) => ({ roomId, number })),
            })
          : innOff();
      }),
      http.post<{ id: string }, RoomCharge>(
        "*/api/v1/bill-parts/:id/room-charge",
        async ({ request, params: { id } }) => {
          const key = request.headers.get("idempotency-key");
          const body = await request.json();
          roomCharges.push({ partId: id, body, key });
          return answer(key, () => chargeRoom(id, body));
        },
      ),
      http.post<{ id: string }, StartCharge>(
        "*/api/v1/bill-parts/:id/charges",
        async ({ request, params: { id } }) => {
          const key = request.headers.get("idempotency-key");
          const body = await request.json();
          started.push({ partId: id, body, key });
          return answer(key, () => charge(id, body));
        },
      ),
      http.get<{ id: string }>("*/api/v1/charges/:id", ({ params: { id } }) => {
        reads.push(id);
        const found = charges.find((one) => one.id === id);
        return found
          ? HttpResponse.json({ data: found })
          : refuse(404, "not_found", "No such charge");
      }),
      http.post<{ id: string }, { code: string }>(
        "*/api/v1/charges/:id/otp",
        async ({ request, params: { id } }) => {
          const key = request.headers.get("idempotency-key");
          const { code } = await request.json();
          codes.push({ chargeId: id, code, key });
          return answer(key, () =>
            onWaiting(id, () => {
              if (code === "123456") return settle(id, { status: "succeeded" });
              return refuseFields(422, "validation", "Some fields are not valid", {
                code: "That code is not right. Ask the guest to check it",
              });
            }),
          );
        },
      ),
      http.post<{ id: string }>("*/api/v1/charges/:id/cancel", ({ request, params: { id } }) => {
        const key = request.headers.get("idempotency-key");
        cancels.push({ chargeId: id, key });
        return answer(key, () =>
          onWaiting(id, () => settle(id, { status: venue.tooLate ? "succeeded" : "cancelled" })),
        );
      }),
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
        return view ? read(view) : refuse(404, "not_found", "No such bill");
      }),
      http.post<{ id: string }, ApplyAdjustment>(
        "*/api/v1/bills/:id/adjustments",
        async ({ request, params: { id } }) => {
          const key = request.headers.get("idempotency-key");
          const body = await request.json();
          adjustments.push({ write: "apply", id, body, key });
          return answer(key, () => apply(id, body));
        },
      ),
      ...decisions,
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
      http.post<{ id: string }, VoidBill>(
        "*/api/v1/bills/:id/void",
        async ({ request, params: { id } }) => {
          const key = request.headers.get("idempotency-key");
          voids.push({ body: await request.json(), key });
          return answer(key, () => voidIt(id));
        },
      ),
    ],
  };
}
