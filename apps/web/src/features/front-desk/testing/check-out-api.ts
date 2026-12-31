import type { BookingWithContact, CheckOut, FolioLine } from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { changed, refuse } from "@/shared/testing/refusals";
import type { createFolioApi } from "./folio-api";
import type { createFrontDeskApi } from "./front-desk-api";

/**
 * `POST /inn/bookings/{id}/check-out` over the folio's and the booking's own
 * routes, refusing in the API's order (EPIC-06/D13). As there, a refusal is
 * kept under its `Idempotency-Key` too.
 */
export function createCheckOutApi(
  { state: folioState }: ReturnType<typeof createFolioApi>,
  { state: deskState }: ReturnType<typeof createFrontDeskApi>,
) {
  const desk = deskState as { booking?: BookingWithContact };
  const state = {
    /** A night that is due and not on the folio yet: the check-out posts it. */
    dueNight: null as FolioLine | null,
    /** The day after the last night, when the guest leaves early. */
    leavesOn: null as string | null,
    /** How the next one is answered: `lost` is made, and only its answer is lost. */
    next: "answer" as "answer" | "lost" | "unmade",
  };
  const sent: { body: CheckOut; key: string | null }[] = [];
  const answers = new Map<string, () => Response>();
  const conflict = (reason: string, message: string, details: object = {}) =>
    refuse(409, "conflict", message, { reason, ...details });

  const make = ({ version }: CheckOut): (() => Response) => {
    const booking = desk.booking!;
    if (booking.status === "booked") {
      return () => conflict("not_checked_in", "The guest is not checked in");
    }
    if (booking.status !== "checked_in") return () => conflict("not_live", "The booking has ended");
    if (version !== booking.version) return changed;
    if (state.dueNight) {
      const lines = [...folioState.folio!.lines, state.dueNight];
      const balance = folioState.folio!.balance + state.dueNight.amount;
      folioState.folio = { ...folioState.folio!, lines, balance };
      state.dueNight = null;
    }
    const { balance, pendingCharge } = folioState.folio!;
    if (balance !== 0) {
      return () => conflict("balance_due", "The folio has a balance to pay", { balance });
    }
    if (pendingCharge) {
      return () =>
        conflict("charge_pending", "A charge is waiting for the guest", { charge: pendingCharge });
    }
    const now: BookingWithContact = {
      ...booking,
      status: "checked_out",
      ...(state.leavesOn && { checkOutDate: state.leavesOn, nights: 1 }),
      version: version + 1,
    };
    desk.booking = now;
    folioState.folio = { ...folioState.folio!, status: "closed" };
    const data = { booking: now, folio: folioState.folio };
    return () => HttpResponse.json({ data });
  };

  return {
    state,
    sent,
    handlers: [
      http.post("*/api/v1/inn/bookings/:id/check-out", async ({ request }) => {
        const key = request.headers.get("idempotency-key");
        const body = (await request.json()) as CheckOut;
        sent.push({ body, key });
        const { next } = state;
        state.next = "answer";
        if (next === "unmade") return HttpResponse.error();
        const answer = (key && answers.get(key)) || make(body);
        if (key) answers.set(key, answer);
        return next === "lost" ? HttpResponse.error() : answer();
      }),
    ],
  };
}
