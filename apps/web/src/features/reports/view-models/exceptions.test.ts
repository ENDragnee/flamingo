import { EXCEPTION_KINDS } from "@waldo/contracts";
import { describe, expect, it } from "vitest";
import { exceptionOf } from "../testing/reports-api";
import {
  amountNote,
  exceptionsQuery,
  factsOf,
  kindChips,
  momentClock,
  NO_FILTERS,
  totalsOf,
} from "./exceptions";

const clock = momentClock("Africa/Addis_Ababa");
const DATES = { from: "2026-12-28", to: "2026-12-29" };
const ABEL = { id: "a-1", name: "Abel Bekele" };
const facts = (change: Parameters<typeof exceptionOf>[1]) =>
  factsOf(exceptionOf("1", change), clock).map(({ name, text }) => `${name}: ${text}`);

describe("exceptionsQuery", () => {
  it("sends only the filters that are chosen", () => {
    expect(exceptionsQuery(DATES, NO_FILTERS)).toEqual(DATES);
    expect(exceptionsQuery(DATES, { kind: "void", by: "a-1" })).toEqual({
      ...DATES,
      kinds: "void",
      staffId: "a-1",
    });
  });
});

describe("kindChips", () => {
  const totals = EXCEPTION_KINDS.map((kind) => ({ kind, count: 0, amount: 0 }));
  const labels = (of: typeof totals) => kindChips(of).map(({ label, count }) => [label, count]);

  it("has each kind's count and total, no amount for rejected rounds or for none", () => {
    const some = totalsOf(totals, [
      { kind: "discount", count: 2, amount: 45_000 },
      { kind: "rejected_round", count: 3, amount: 0 },
      { kind: "cash_difference", count: 1, amount: -15_000 },
    ]);
    expect(labels(some)).toEqual([
      ["All", "6"],
      ["Discount", "2 · 450.00 ETB"],
      ["Comp", "0"],
      ["Void", "0"],
      ["Rejected round", "3"],
      ["Manual payment", "0"],
      ["Overpayment", "0"],
      ["Cash difference", "1 · -150.00 ETB"],
      ["Folio reversal", "0"],
    ]);
  });

  it("says nothing of what is not known", () => {
    const one = totalsOf(undefined, [{ kind: "comp", count: 1, amount: 500 }]);
    expect(labels(one).slice(0, 3)).toEqual([
      ["All", undefined],
      ["Discount", undefined],
      ["Comp", "1 · 5.00 ETB"],
    ]);
  });
});

describe("factsOf", () => {
  it("leaves out what the API has no value for", () => {
    expect(facts({})).toEqual([]);
  });

  it("has each kind's own fields", () => {
    expect(facts({ item: "Tibs", approvedBy: ABEL })).toEqual([
      "Item: Tibs",
      "Approved by: Abel Bekele",
    ]);
    expect(facts({ kind: "rejected_round", owner: ABEL, roundNumber: 2, note: "No beer" })).toEqual(
      ["Bill's owner: Abel Bekele", "Round: 2", "Note: No beer"],
    );
    expect(
      facts({ kind: "cash_difference", expectedCash: 1_240_000, countedCash: 1_225_000 }),
    ).toEqual(["Expected cash: 12,400.00 ETB", "Counted cash: 12,250.00 ETB"]);
    expect(facts({ kind: "folio_reversal", reversedKind: "room_charge", movedTo: "104" })).toEqual([
      "Line reversed: Room charge",
      "Moved to room: 104",
    ]);
  });

  it("says whether a payment was reviewed, by whom and when", () => {
    const payment = { kind: "manual_payment", method: "telebirr", reference: "TB-1" } as const;
    expect(facts(payment)).toEqual(["Method: Telebirr", "Reference: TB-1", "Reviewed: Not yet"]);
    const reviewed = { reviewedBy: ABEL, reviewedAt: "2026-12-29T22:30:00.000Z" };
    expect(facts({ ...payment, ...reviewed }).at(-1)).toBe(
      "Reviewed: Abel Bekele, 30 Dec 2026, 01:30",
    );
    expect(facts({ ...payment, ...reviewed, reviewedBy: null }).at(-1)).toBe(
      "Reviewed: 30 Dec 2026, 01:30",
    );
  });

  it("names the business day of what was done after midnight", () => {
    expect(facts({ at: "2026-12-29T21:30:00.000Z" })).toEqual(["Business day: 29 Dec 2026"]);
  });
});

describe("amountNote", () => {
  it("says which way a cash difference went, and that a payment has its tip", () => {
    expect(amountNote({ kind: "cash_difference", amount: -15_000 })).toBe("short");
    expect(amountNote({ kind: "cash_difference", amount: 5_000 })).toBe("over");
    expect(amountNote({ kind: "manual_payment", amount: 5_000 })).toBe("with any tip");
    expect(amountNote({ kind: "discount", amount: 5_000 })).toBeNull();
    expect(amountNote({ kind: "rejected_round", amount: null })).toBeNull();
  });
});
