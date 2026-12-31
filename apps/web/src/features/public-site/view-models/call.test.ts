import { describe, expect, it } from "vitest";
import { callAnswer, NOT_SENT, pressKey, TOO_MANY } from "./call";

const refused = (code: string) => ({ error: { code, message: "For developers" } });

describe("the answer to a call", () => {
  it("is the server's words when a waiter is on the way", () => {
    expect(callAnswer(200, { data: { message: "A waiter is on the way" } })).toEqual({
      step: "coming",
      message: "A waiter is on the way",
    });
  });

  it("never says so on an answer it cannot read", () => {
    for (const body of [null, {}, { data: {} }, "<html>"]) {
      expect(callAnswer(200, body)).toEqual({ step: "failed", message: NOT_SENT });
    }
  });

  it("is an old code only when the call route says so", () => {
    expect(callAnswer(404, refused("not_found"))).toEqual({ step: "outOfDate" });
    expect(callAnswer(404, null)).toEqual({ step: "failed", message: NOT_SENT });
  });

  it("asks to wait after too many calls", () => {
    expect(callAnswer(429, refused("rate_limited"))).toEqual({ step: "failed", message: TOO_MANY });
  });

  it("asks to try again after anything else", () => {
    expect(callAnswer(500, refused("internal"))).toEqual({ step: "failed", message: NOT_SENT });
    expect(callAnswer(502, null)).toEqual({ step: "failed", message: NOT_SENT });
  });
});

describe("the key of a press", () => {
  const newKey = () => "new";
  const failed = { key: "first", at: 1_000 };

  it("is new for a first press", () => {
    expect(pressKey(null, 5_000, newKey)).toEqual({ key: "new", at: 5_000 });
  });

  it("stays while a failed press is tried again, counted from the first try", () => {
    expect(pressKey(failed, 60_999, newKey)).toBe(failed);
  });

  it("is new a minute later, so an old answer never stands in for a call", () => {
    expect(pressKey(failed, 61_000, newKey)).toEqual({ key: "new", at: 61_000 });
  });
});
