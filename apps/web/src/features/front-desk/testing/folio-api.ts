import type {
  Charge,
  Folio,
  FolioLine,
  FolioPayment,
  ReverseFolioLine,
  StartFolioCharge,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { chargeOf, pendingOf } from "@/shared/testing/charges";
import { refuse, refuseFields } from "@/shared/testing/refusals";
import { ME, refOf } from "./front-desk-api";

const HANA = { id: ME, name: "Hana Front Desk" };

/** A night at 3,500 ETB that the night audit posted. */
export const lineOf = (id: string, over: Partial<FolioLine> = {}): FolioLine => ({
  id,
  kind: "night",
  description: "Night of 30 Dec · Deluxe Double",
  amount: 350_000,
  nightDate: "2026-12-30",
  paymentId: null,
  reference: null,
  reversesId: null,
  reason: null,
  postedBy: null,
  postedAt: "2026-12-30T11:05:00.000Z",
  reversed: false,
  ...over,
});

/** A bar bill of 900 ETB. */
export const barBill = lineOf("line-bar", {
  kind: "room_charge",
  description: "T2 · part 1 of 2",
  amount: 90_000,
  nightDate: null,
  paymentId: "payment-bar",
  postedBy: { id: "waiter-1", name: "Bethel Waiter" },
});

const balanceOf = (lines: readonly FolioLine[]) =>
  lines.reduce((total, { amount }) => total + amount, 0);

/** The folio of Ahmed Ali in room 104: one night, unless `lines` says otherwise. */
export const folioOf = ({ lines = [lineOf("line-1")], ...over }: Partial<Folio> = {}): Folio => ({
  id: "folio-1",
  status: "open",
  openedAt: "2026-12-30T11:05:00.000Z",
  closedAt: null,
  booking: {
    id: "booking-1",
    guest: { id: "guest-1", fullName: "Ahmed Ali", surname: "Ali" },
    room: refOf("104"),
    checkInDate: "2026-12-30",
    checkOutDate: "2027-01-01",
    status: "checked_in",
  },
  lines,
  balance: balanceOf(lines),
  pendingCharge: null,
  ...over,
});

const METHOD = { cash: "Cash", card: "Card", telebirr: "Telebirr", cbe_birr: "CBE Birr" };

/** One request as the API got it. */
interface Sent<Body> {
  body: Body;
  key: string | null;
}

/** The folio's routes and its charges', refusing as the API does (EPIC-06/D17, D18). */
export function createFolioApi(folio: Folio | null) {
  /** What a test may change as someone else would. */
  const state = {
    folio,
    dayOpen: true,
    cardProvider: false,
    provider: "on" as "on" | "off",
    /** How the next write is answered: `lost` is made, and only its answer is lost. */
    next: "answer" as "answer" | "lost" | "unmade",
    /** The surname of the guest in each room, by the room's id. */
    surnames: { [refOf("201").id]: "Bekele" } as Record<string, string>,
  };
  const charges: Charge[] = [];
  const payments: Sent<FolioPayment>[] = [];
  const started: Sent<StartFolioCharge>[] = [];
  const reversals: Sent<ReverseFolioLine & { lineId: string }>[] = [];
  /** The first answer to each key, for a request that comes again. */
  const answers = new Map<string, unknown>();

  const post = (line: FolioLine) => {
    const before = state.folio!;
    const lines = [...before.lines, line];
    state.folio = { ...before, lines, balance: balanceOf(lines) };
  };
  const pay = (amount: number, method: keyof typeof METHOD) =>
    post(
      lineOf(`line-${state.folio!.lines.length + 1}`, {
        kind: "payment",
        description: METHOD[method],
        amount: -amount,
        nightDate: null,
        paymentId: `payment-${state.folio!.lines.length + 1}`,
        postedBy: HANA,
      }),
    );
  const conflict = (reason: string, message: string) =>
    refuse(409, "conflict", message, { reason });
  const refusedPayment = (amount: number): Response | null => {
    const { status, balance, pendingCharge } = state.folio!;
    if (status === "closed") return conflict("folio_closed", "The folio is closed");
    if (!state.dayOpen) {
      return conflict("day_not_open", "The day has not been opened yet. Ask the cashier.");
    }
    if (amount > balance) {
      return refuseFields(422, "validation", "Some fields are not valid", {
        amount: `The folio has ${(balance / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} ETB due`,
      });
    }
    return pendingCharge
      ? conflict(
          "charge_pending",
          "A charge is waiting for the guest on this folio. Cancel it first",
        )
      : null;
  };

  /** Answers a write once per key, and loses the answer when the test asks for it. */
  const answered = async <Body>(
    request: Request,
    log: Sent<Body>[],
    make: (body: Body) => Response | object,
    extra: object = {},
  ): Promise<Response> => {
    const key = request.headers.get("idempotency-key");
    const body = (await request.json()) as Body;
    log.push({ body: { ...body, ...extra }, key });
    const { next } = state;
    state.next = "answer";
    if (next === "unmade") return HttpResponse.error();
    const made = key && answers.has(key) ? (answers.get(key) as object) : make(body);
    if (made instanceof Response) return made;
    if (key) answers.set(key, made);
    return next === "lost"
      ? HttpResponse.error()
      : HttpResponse.json({ data: made }, { status: 201 });
  };

  /** Starts a charge as another device would. */
  const charge = ({ method, amount, phone }: StartFolioCharge): Charge => {
    const made = chargeOf({
      id: `charge-${charges.length + 1}`,
      billPartId: null,
      folioId: state.folio!.id,
      method,
      amount,
      phoneMasked: phone ? `09•••••${phone.slice(-3)}` : null,
      action:
        method === "card"
          ? { kind: "redirect", url: "https://simulated.invalid/card/SIM-1" }
          : method === "cbe_birr"
            ? { kind: "otp", length: 6 }
            : { kind: "ussd_push" },
    });
    charges.push(made);
    state.folio = { ...state.folio!, pendingCharge: pendingOf(made) };
    return made;
  };
  /** Ends a charge as the provider would; one that succeeded pays the folio. */
  const settle = (id: string, end: Partial<Charge>): Charge => {
    const at = charges.findIndex((one) => one.id === id);
    const ended: Charge = {
      ...charges[at]!,
      action: null,
      ...(end.status === "succeeded" && { providerRef: `SIM-${id}` }),
      ...end,
    };
    charges[at] = ended;
    state.folio = { ...state.folio!, pendingCharge: null };
    if (ended.status === "succeeded") pay(ended.amount, ended.method as keyof typeof METHOD);
    return ended;
  };

  return {
    state,
    charges,
    payments,
    started,
    reversals,
    charge,
    settle,
    handlers: [
      http.get("*/api/v1/inn/bookings/:id/folio", () =>
        state.folio
          ? HttpResponse.json({ data: state.folio })
          : refuse(404, "not_found", "The booking has no folio until the guest checks in"),
      ),
      http.post("*/api/v1/inn/folios/:id/payments", ({ request }) =>
        answered(request, payments, (body: FolioPayment) => {
          const refused = refusedPayment(body.amount);
          if (refused) return refused;
          if (body.entry === "pos" && !body.reason && state.cardProvider) {
            return refuseFields(422, "validation", "Some fields are not valid", {
              reason: "Card is charged through the provider. Say why it is typed in instead",
            });
          }
          pay(body.amount, body.method);
          return state.folio!;
        }),
      ),
      http.post("*/api/v1/inn/folios/:id/charges", ({ request }) =>
        answered(request, started, (body: StartFolioCharge) => {
          const refused = refusedPayment(body.amount);
          if (refused) return refused;
          return state.provider === "off"
            ? refuse(503, "unavailable", "Mobile payment is not available now. Enter it by hand", {
                reason: "provider_unavailable",
              })
            : charge(body);
        }),
      ),
      http.post("*/api/v1/inn/folios/:id/lines/:lineId/reverse", ({ request, params }) => {
        const lineId = String(params["lineId"]);
        return answered(
          request,
          reversals,
          ({ reason, moveTo }: ReverseFolioLine & { lineId: string }) => {
            const { lines, status, balance } = state.folio!;
            const line = lines.find(({ id }) => id === lineId)!;
            if (status === "closed") return conflict("folio_closed", "The folio is closed");
            if (moveTo && !(moveTo.roomId in state.surnames)) {
              return conflict("room_not_occupied", "No guest is checked in to that room");
            }
            if (line.reversed) {
              return conflict("already_reversed", "The line has been reversed already");
            }
            if (line.amount > balance) {
              return conflict("would_owe_guest", "Reversing it would leave the guest owed money");
            }
            if (
              moveTo &&
              moveTo.surname.toLowerCase() !== state.surnames[moveTo.roomId]!.toLowerCase()
            ) {
              return refuseFields(422, "validation", "Some fields are not valid", {
                "moveTo.surname": "That surname does not match the guest in this room.",
              });
            }
            state.folio = {
              ...state.folio!,
              lines: lines.map((one) => (one.id === lineId ? { ...one, reversed: true } : one)),
            };
            post(
              lineOf(`${lineId}-reversal`, {
                kind: "reversal",
                description: `Reversed: ${line.description}`,
                amount: -line.amount,
                reversesId: lineId,
                reason,
                postedBy: HANA,
              }),
            );
            return state.folio!;
          },
          { lineId },
        );
      }),
      http.get("*/api/v1/charges/:id", ({ params }) => {
        const found = charges.find(({ id }) => id === params["id"]);
        return found
          ? HttpResponse.json({ data: found })
          : refuse(404, "not_found", "No such charge");
      }),
      http.post<{ id: string }, { code: string }>(
        "*/api/v1/charges/:id/otp",
        async ({ request, params: { id } }) =>
          (await request.json()).code === "123456"
            ? HttpResponse.json({ data: settle(id, { status: "succeeded" }) })
            : refuseFields(422, "validation", "Some fields are not valid", {
                code: "That code is not right. Ask the guest to check it",
              }),
      ),
      http.post("*/api/v1/charges/:id/cancel", ({ params }) =>
        HttpResponse.json({ data: settle(String(params["id"]), { status: "cancelled" }) }),
      ),
    ],
  };
}
