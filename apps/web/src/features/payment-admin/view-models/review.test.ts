import { describe, expect, it } from "vitest";
import { manualEntry, overpaymentEntry } from "../testing/payment-admin-api";
import { entryName, paidFor, toGiveBack } from "./review";

describe("paidFor", () => {
  it("names the bill, or the room's folio", () => {
    expect(paidFor(manualEntry())).toEqual({ label: "Table 4", kind: "Bill #12" });
    const folio = { id: "folio-1", bookingId: "booking-1", label: "Room 104 · Ahmed Ali" };
    expect(paidFor(manualEntry({}, { bill: null, folio }))).toEqual({
      label: "Room 104 · Ahmed Ali",
      kind: "Room folio",
    });
  });
});

describe("entryName", () => {
  it("has what was paid, how and how much", () => {
    expect(entryName(manualEntry())).toBe("Table 4, Telebirr 570.00 ETB");
  });
});

describe("toGiveBack", () => {
  it("is all of an overpayment, its tip included, and nothing of a manual payment", () => {
    expect(toGiveBack(overpaymentEntry())).toBe("320.00 ETB");
    expect(toGiveBack(manualEntry({ tip: 1_000 }))).toBeNull();
  });
});
