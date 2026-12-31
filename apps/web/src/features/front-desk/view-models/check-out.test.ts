import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { detailsOf, refOf } from "../testing/front-desk-api";
import { checkedOutText, checkOutRefusalText, isSettled } from "./check-out";

const CHARGE = {
  id: "charge-1",
  method: "telebirr" as const,
  amount: 100_000,
  expiresAt: "2026-12-30T12:00:00.000Z",
};

describe("isSettled", () => {
  it("needs a zero balance and no charge that waits", () => {
    expect(isSettled({ balance: 0, pendingCharge: null })).toBe(true);
    expect(isSettled({ balance: 1, pendingCharge: null })).toBe(false);
    expect(isSettled({ balance: 0, pendingCharge: CHARGE })).toBe(false);
  });
});

describe("checkedOutText", () => {
  const before = detailsOf({ room: refOf("104") });

  it("names the guest and the room", () => {
    expect(checkedOutText(before, before)).toBe("Checked Ahmed Ali out of room 104.");
  });

  it('says that a stay ended early (spec "Early departure")', () => {
    expect(checkedOutText(before, { ...before, checkOutDate: "2026-12-31" })).toBe(
      "Checked Ahmed Ali out of room 104. The stay ends on Thu 31 Dec instead of Fri 1 Jan, and the later nights are free again.",
    );
  });
});

describe("checkOutRefusalText", () => {
  const conflict = (details: object) =>
    new ApiError(409, "conflict", "In the API's words", details);
  const text = (error: unknown, takesPayments = true) =>
    checkOutRefusalText(error, { takesPayments });

  it('says what was due, and who can take it (spec "Balance due")', () => {
    const error = conflict({ reason: "balance_due", balance: 120_000 });
    expect(text(error)).toBe(
      "Not checked out: the folio had 1,200.00 ETB due. Take the payment, then check out.",
    );
    expect(text(error, false)).toBe(
      "Not checked out: the folio had 1,200.00 ETB due. Someone who takes folio payments has to settle it first.",
    );
  });

  it('names the charge that waited (spec "Charge still waiting")', () => {
    expect(text(conflict({ reason: "charge_pending", charge: CHARGE }))).toBe(
      "Not checked out: a charge of 1,000.00 ETB by Telebirr was waiting for the guest. Check out once it is paid or cancelled.",
    );
  });

  it.each([
    [conflict({ reason: "not_checked_in" }), /^The guest is not checked in/],
    [conflict({ reason: "not_live" }), "The guest is checked out already."],
    [new ApiError(409, "record_changed", "Changed"), /^Someone else changed this booking/],
    [new ApiError(404, "not_found", "None"), "This booking is no longer there."],
    [new ApiError(403, "forbidden", "The inn is switched off"), "The inn is switched off"],
    [new ApiError(0, "network", "No answer"), /^No answer came, so the guest may be checked out/],
  ])("says the rest in plain words", (error, words) => {
    expect(text(error)).toMatch(words);
  });
});
