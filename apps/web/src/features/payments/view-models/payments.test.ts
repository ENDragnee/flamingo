import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { billOf, partOf } from "../testing/payment-api";
import {
  blockedText,
  paidText,
  partToPay,
  paymentRefusalOf,
  readCharge,
  readPayment,
} from "./payments";

type Taken = Parameters<typeof readPayment>[0];

const typed = (change: Partial<Taken> = {}): Taken => ({
  entry: "counter",
  method: "telebirr",
  roomId: "",
  surname: "",
  phone: "",
  tip: "",
  reference: "",
  reason: "",
  ...change,
});

describe("readPayment", () => {
  it("takes cash with nothing else, and leaves out what was typed for another entry", () => {
    expect(readPayment(typed({ reference: "POS-1", reason: "x" }), true)).toEqual({
      body: { entry: "counter", method: "cash" },
    });
  });

  it("reads the tip in birr, and sends none for 0", () => {
    expect(readPayment(typed({ tip: "100.50" }), false)).toEqual({
      body: { entry: "counter", method: "cash", tip: 10_050 },
    });
    expect(readPayment(typed({ tip: "0" }), false)).toEqual({
      body: { entry: "counter", method: "cash" },
    });
    for (const tip of ["abc", "-5", "1.234"]) {
      expect(readPayment(typed({ tip }), false)).toEqual({
        problems: { tip: "Enter an amount in birr, like 100 or 100.50" },
      });
    }
  });

  it("needs the POS reference for a card, and a reason once a provider is set for it", () => {
    const card = typed({ entry: "pos", reference: " APP-48 " });
    expect(readPayment({ ...card, reference: " " }, false)).toEqual({
      problems: { reference: "Enter the POS approval reference" },
    });
    expect(readPayment(card, false)).toEqual({
      body: { entry: "pos", method: "card", reference: "APP-48" },
    });
    expect(readPayment(card, true)).toHaveProperty("problems.reason");
    expect(readPayment({ ...card, reason: "Form would not open" }, true)).toEqual({
      body: { entry: "pos", method: "card", reference: "APP-48", reason: "Form would not open" },
    });
  });

  it("needs a reference and a reason by hand", () => {
    expect(readPayment(typed({ entry: "manual" }), false)).toEqual({
      problems: { reference: "Enter the reference", reason: "Say why it is entered by hand" },
    });
  });
});

describe("readCharge", () => {
  it("takes the guest's phone however it is written, and the tip in birr", () => {
    expect(readCharge({ phone: "0911 234-567", tip: "" }, "telebirr")).toEqual({
      body: { method: "telebirr", phone: "0911234567" },
    });
    expect(readCharge({ phone: "+251711234567", tip: "50" }, "cbe_birr")).toEqual({
      body: { method: "cbe_birr", phone: "+251711234567", tip: 5_000 },
    });
  });

  it("sends no phone number for a card, also when one was typed for another method", () => {
    expect(readCharge({ phone: "0911234567", tip: "50" }, "card")).toEqual({
      body: { method: "card", tip: 5_000 },
    });
    expect(readCharge({ phone: "", tip: "0" }, "card")).toEqual({ body: { method: "card" } });
    expect(readCharge({ phone: "", tip: "x" }, "card")).toEqual({
      problems: { tip: "Enter an amount in birr, like 100 or 100.50" },
    });
  });

  it("says what is missing", () => {
    for (const phone of ["", "0811234567", "091123456"]) {
      expect(readCharge({ phone, tip: "x" }, "telebirr")).toEqual({
        problems: {
          phone: "Enter the guest's phone number, such as 0911 234 567",
          tip: "Enter an amount in birr, like 100 or 100.50",
        },
      });
    }
  });
});

describe("what can be paid", () => {
  it("is the next part due, one with a charge waiting last", () => {
    const pendingCharge = {
      id: "charge-1",
      method: "telebirr" as const,
      amount: 100,
      expiresAt: "2026-12-30T18:00:00.000Z",
    };
    const waiting = partOf(2, 100, { pendingCharge });
    const parts = [partOf(1, 100, { status: "paid" }), waiting, partOf(3, 100)];
    expect(partToPay({ parts })?.index).toBe(3);
    // It can be chosen, to follow its charge; one that is paid can't.
    expect(partToPay({ parts }, "part-2")?.index).toBe(2);
    expect(partToPay({ parts }, "part-1")?.index).toBe(3);
    expect(partToPay({ parts: [partOf(1, 100), partOf(2, 100)] }, "part-2")?.index).toBe(2);
    expect(partToPay({ parts: [waiting] })?.index).toBe(2);
  });

  it("is nothing while the bill is locked or once it is closed", () => {
    expect(blockedText(billOf({ lock: "not_served" }))).toBe(
      "Payment unlocks once every item is served",
    );
    expect(blockedText(billOf({ lock: "adjustment_pending" }))).toBe("Waiting for admin approval");
    const closed = (status: "paid" | "voided") =>
      blockedText(billOf({ lock: "closed", bill: { ...billOf().bill, status } }));
    expect(closed("paid")).toBe("This bill is paid and closed.");
    expect(closed("voided")).toBe("This bill was voided.");
  });
});

describe("what is said", () => {
  it("names the method, what was taken and the tip in it", () => {
    const sent = { partId: "part-1", amountDue: 110_000 };
    expect(paidText({ ...sent, body: { entry: "counter", method: "cash" } })).toBe(
      "1,100.00 ETB taken by Cash.",
    );
    expect(
      paidText({ ...sent, body: { entry: "pos", method: "card", reference: "A", tip: 10_000 } }),
    ).toBe("1,200.00 ETB taken by Card, with a 100.00 ETB tip.");
  });

  it("explains a part that was paid or replaced meanwhile", () => {
    const refusal = (status: number, code: string) =>
      paymentRefusalOf(new ApiError(status, code, "x")).message;
    expect(refusal(409, "record_changed")).toBe("This was already paid.");
    expect(refusal(404, "not_found")).toMatch(/The bill changed meanwhile/);
  });
});
