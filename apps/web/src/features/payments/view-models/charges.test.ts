import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { chargeOf, partOf, pendingOf } from "../testing/payment-api";
import {
  cardForm,
  clockText,
  codeSentText,
  failureText,
  followCharges,
  overText,
  partCharge,
  readCharge,
  secondsLeft,
  unreadText,
  type PartCharge,
} from "./charges";

const waiting = partOf(1, 110_000, { pendingCharge: pendingOf(chargeOf()) });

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

describe("a part's charge", () => {
  it("is followed from the bill, and stays known once it is over", () => {
    const followed = followCharges({}, [waiting, partOf(2, 100)]);
    expect(followed).toEqual({ "part-1": "charge-1" });
    expect(followCharges(followed, [waiting])).toBe(followed);
    expect(followCharges(followed, [partOf(1, 110_000)])).toBe(followed);
    const next = partOf(1, 100, { pendingCharge: pendingOf(chargeOf({ id: "charge-2" })) });
    expect(followCharges(followed, [next])).toEqual({ "part-1": "charge-2" });
  });

  it("goes by the charge as read, and until then by the bill", () => {
    expect(partCharge(waiting, undefined)).toMatchObject({ state: "waiting", charge: null });
    expect(partCharge(waiting, chargeOf())).toMatchObject({ state: "waiting", id: "charge-1" });
    expect(partCharge(waiting, chargeOf({ status: "succeeded" }))?.state).toBe("confirmed");
    for (const status of ["declined", "failed", "expired"] as const) {
      expect(partCharge(waiting, chargeOf({ status }))?.state).toBe("ended");
    }
    expect(partCharge(waiting, chargeOf({ status: "cancelled" }))).toBeNull();
    expect(partCharge(partOf(1, 100), undefined)).toBeNull();
    const paid = partOf(1, 100, { status: "paid" });
    expect(partCharge(paid, chargeOf({ status: "succeeded" }))).toBeNull();
  });
});

it("opens a card form on https only, once the charge has one", () => {
  const at = (url: string) =>
    cardForm(chargeOf({ method: "card", action: { kind: "redirect", url } }));
  expect(at("https://pay.test/1")).toEqual({ url: "https://pay.test/1" });
  for (const url of ["http://pay.test/1", "javascript:alert(1)", "/card", ""]) {
    expect(at(url)).toBe("unsafe");
  }
  expect(cardForm(null)).toBe("not_ready");
  expect(cardForm(chargeOf({ method: "card" }))).toBe("not_ready");
});

it("counts down, never past the charge's own time when the device's clock is off", () => {
  const createdAt = "2026-12-30T18:00:00.000Z";
  const expiresAt = "2026-12-30T18:01:30.000Z";
  const shown = partCharge(waiting, chargeOf({ createdAt, expiresAt })) as Extract<
    PartCharge,
    { state: "waiting" }
  >;
  const at = (time: string) => secondsLeft(shown, Date.parse(time));
  expect(at("2026-12-30T18:00:25.000Z")).toBe(65);
  expect(at("2026-12-30T17:00:00.000Z")).toBe(90);
  expect(at("2026-12-30T19:00:00.000Z")).toBe(0);
  expect([90, 65, 9].map(clockText)).toEqual(["1:30", "1:05", "0:09"]);
});

describe("what is said", () => {
  it("names why a charge took nothing", () => {
    const said = (
      [
        "declined_by_guest",
        "wrong_pin",
        "insufficient_balance",
        "timed_out",
        "provider_unavailable",
        "other",
        null,
      ] as const
    ).map((failure) => failureText({ failure, method: "cbe_birr" }));
    expect(said).toEqual([
      "Declined by guest",
      "Wrong PIN too many times",
      "Not enough balance",
      "No answer in time",
      "CBE Birr can't be reached now",
      "The charge did not go through",
      "The charge did not go through",
    ]);
  });

  it("says it of a card in a card's words", () => {
    const said = (failure: "declined_by_guest" | "timed_out" | "provider_unavailable" | "other") =>
      failureText({ failure, method: "card" });
    expect(said("declined_by_guest")).toBe("Card declined");
    expect(said("timed_out")).toBe("The card form was not completed in time");
    expect(said("provider_unavailable")).toBe("The card provider can't be reached now");
    expect(said("other")).toBe("The charge did not go through");
    expect(overText(chargeOf({ status: "cancelled", method: "card" }))).toMatch(
      /Close the card form/,
    );
  });

  it("says what was paid with its reference, and that a cancelled one took nothing", () => {
    const paid = chargeOf({
      status: "succeeded",
      amount: 120_000,
      tip: 10_000,
      providerRef: "SIM-1",
    });
    expect(overText(paid)).toBe(
      "1,200.00 ETB paid by Telebirr, with a 100.00 ETB tip. Reference SIM-1.",
    );
    expect(overText(chargeOf({ status: "cancelled" }))).toMatch(/Nothing was taken/);
    expect(overText(chargeOf({ status: "declined" }))).toBeNull();
    expect(codeSentText(chargeOf())).toBe("The code was sent. Waiting for Telebirr to confirm.");
    expect(codeSentText(paid)).toBe("");
  });

  it("goes on trying only while the server gives no answer", () => {
    expect(unreadText(new ApiError(0, "unknown", "x"))).toMatch(/Still trying/);
    expect(unreadText(new ApiError(404, "not_found", "x"))).toBe("There is no such charge.");
  });
});
