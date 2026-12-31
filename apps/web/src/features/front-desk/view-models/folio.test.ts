import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { chargeOf, pendingOf } from "@/shared/testing/charges";
import { barBill, folioOf, lineOf } from "../testing/folio-api";
import { boardOf, occupiedBy, refOf, roomOf } from "../testing/front-desk-api";
import {
  amountText,
  canReverse,
  folioChargeOf,
  NO_FOLIO_PAYMENT,
  otherOccupiedRooms,
  postedByText,
  readFolioPayment,
  readReversal,
  reversalRefusalOf,
  reversedText,
  takenText,
  type FolioPaymentDraft,
} from "./folio";

const typed = (change: Partial<FolioPaymentDraft> = {}) => ({ ...NO_FOLIO_PAYMENT, ...change });

describe("the lines", () => {
  it("are reversed once, on an open folio, and never a payment or a reversal", () => {
    const open = folioOf();
    expect(canReverse(open, lineOf("1"))).toBe(true);
    expect(canReverse(open, barBill)).toBe(true);
    expect(canReverse(open, lineOf("1", { reversed: true }))).toBe(false);
    for (const kind of ["payment", "reversal"] as const) {
      expect(canReverse(open, lineOf("1", { kind }))).toBe(false);
    }
    expect(canReverse(folioOf({ status: "closed" }), lineOf("1"))).toBe(false);
  });

  it("name the night audit when nobody posted one", () => {
    expect(postedByText(lineOf("1"))).toBe("Night audit");
    expect(postedByText(barBill)).toBe("Bethel Waiter");
  });
});

describe("readFolioPayment", () => {
  it("takes the balance until another amount is typed", () => {
    expect(readFolioPayment(typed(), 350_050, false)).toEqual({
      sent: { kind: "take", body: { entry: "counter", method: "cash", amount: 350_050 } },
    });
    expect(readFolioPayment(typed({ amount: "1,200.50" }), 350_000, false)).toMatchObject({
      sent: { body: { amount: 120_050 } },
    });
    expect([350_000, 350_050].map(amountText)).toEqual(["3500", "3500.50"]);
  });

  it("asks for an amount above zero, and leaves too much to the API", () => {
    for (const amount of ["", "abc", "-5", "1.234"]) {
      expect(readFolioPayment(typed({ amount }), 100, false)).toEqual({
        problems: { amount: "Enter an amount in birr, like 100 or 100.50" },
      });
    }
    expect(readFolioPayment(typed({ amount: "0" }), 100, false)).toEqual({
      problems: { amount: "Enter an amount above zero" },
    });
    expect(readFolioPayment(typed({ amount: "5000" }), 350_000, false)).toHaveProperty("sent");
  });

  it("charges the guest's phone, and sends none for a card", () => {
    const phone = "0911 234-568";
    expect(readFolioPayment(typed({ entry: "telebirr", phone }), 100, false)).toEqual({
      sent: { kind: "charge", body: { method: "telebirr", phone: "0911234568", amount: 100 } },
    });
    expect(readFolioPayment(typed({ entry: "card", phone }), 100, false)).toEqual({
      sent: { kind: "charge", body: { method: "card", amount: 100 } },
    });
    expect(readFolioPayment(typed({ entry: "cbe_birr", amount: "0" }), 100, false)).toEqual({
      problems: {
        amount: "Enter an amount above zero",
        phone: "Enter the guest's phone number, such as 0911 234 567",
      },
    });
  });

  it("needs what a card or an entry by hand needs on a bill", () => {
    expect(readFolioPayment(typed({ entry: "pos" }), 100, true)).toHaveProperty("problems", {
      reference: "Enter the POS approval reference",
      reason: "Say why the card is not charged through the provider",
    });
    expect(
      readFolioPayment(
        typed({ entry: "manual", method: "cbe_birr", reference: " C-1 ", reason: "Down" }),
        100,
        false,
      ),
    ).toEqual({
      sent: {
        kind: "take",
        body: {
          entry: "manual",
          method: "cbe_birr",
          reference: "C-1",
          reason: "Down",
          amount: 100,
        },
      },
    });
  });
});

it("is done with a confirmed charge once the folio no longer names it", () => {
  const confirmed = { state: "confirmed", method: "telebirr" } as const;
  const waiting = { pendingCharge: pendingOf(chargeOf()) };
  expect(folioChargeOf(waiting, confirmed)).toBe(confirmed);
  expect(folioChargeOf({ pendingCharge: null }, confirmed)).toBeNull();
  const ended = { state: "ended", charge: chargeOf({ status: "declined" }) } as const;
  expect(folioChargeOf({ pendingCharge: null }, ended)).toBe(ended);
});

describe("reversing", () => {
  it("needs a reason, and the surname once a room is chosen", () => {
    expect(readReversal({ reason: " ", roomId: "", surname: "" })).toEqual({
      problems: { reason: "Say why the line is reversed" },
    });
    expect(readReversal({ reason: "x", roomId: "room-1", surname: " " })).toEqual({
      problems: { surname: "Enter the guest's surname" },
    });
    expect(readReversal({ reason: " Wrong ", roomId: "", surname: "Ali" })).toEqual({
      body: { reason: "Wrong" },
    });
    expect(readReversal({ reason: "Wrong", roomId: "room-1", surname: " Ali " })).toEqual({
      body: { reason: "Wrong", moveTo: { roomId: "room-1", surname: "Ali" } },
    });
  });

  it("offers the other rooms with a guest in them", () => {
    const rooms = [
      roomOf("104", { ...refOf("104"), ...occupiedBy("Ahmed Ali") }),
      roomOf("105", refOf("105")),
      roomOf("201", { ...refOf("201"), ...occupiedBy("Sara Bekele") }),
    ];
    expect(otherOccupiedRooms(boardOf({ rooms }), folioOf())).toEqual([refOf("201")]);
  });

  it("says a refusal at the field it is about, in the API's words", () => {
    const at = (field: string) =>
      reversalRefusalOf(
        new ApiError(422, "validation", "x", { fields: [{ field, messages: ["Said"] }] }),
      ).fields;
    expect(at("moveTo.surname")).toMatchObject({ surname: "Said" });
    expect(at("moveTo.roomId")).toMatchObject({ roomId: "Said" });
    expect(at("reason")).toEqual({ reason: "Said" });
    const conflict = (reason: string) =>
      reversalRefusalOf(new ApiError(409, "conflict", "Said", { reason }));
    expect(conflict("room_not_occupied").fields).toEqual({ roomId: "Said" });
    expect(conflict("would_owe_guest")).toEqual({ message: "Said", fields: {} });
  });
});

it("says what was done", () => {
  expect(takenText({ amount: 350_000, method: "cash" })).toBe("3,500.00 ETB taken by Cash.");
  const sent = { lineId: "1", description: "T2", room: null, body: { reason: "x" } };
  expect(reversedText(sent)).toBe("Reversed: T2.");
  expect(reversedText({ ...sent, room: "201" })).toBe("Moved to room 201: T2.");
});
