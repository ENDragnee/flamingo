import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { verifyYagoutPaySignature, yagoutPaySignature } from "./signature";

const secret = "whsec_test_secret";
const body = JSON.stringify({
  id: "evt_1",
  type: "payment.succeeded",
  data: { requestId: "FLM-1" },
});
const now = new Date("2026-12-26T18:00:00Z");
const t = now.getTime() / 1_000;
const header = (at = t, key = secret, raw: string = body) =>
  `t=${at},v1=${yagoutPaySignature(key, at, raw)}`;
const check = (raw: string | Uint8Array, value: string | undefined, at = now) =>
  verifyYagoutPaySignature(raw, value, { secret, now: at, toleranceSeconds: 300 });

describe("yagoutPaySignature", () => {
  it('is the lowercase hex HMAC-SHA256 of "{t}.{rawBody}"', () => {
    const expected = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
    expect(yagoutPaySignature(secret, t, body)).toBe(expected);
    expect(yagoutPaySignature(secret, t, new TextEncoder().encode(body))).toBe(expected);
  });
});

describe("verifyYagoutPaySignature", () => {
  it("accepts a fresh signature, and the body as bytes", () => {
    expect(check(body, header())).toEqual({ valid: true, timestamp: t });
    expect(check(new TextEncoder().encode(body), header()).valid).toBe(true);
  });

  it("accepts a timestamp exactly 300 s off, either way", () => {
    expect(check(body, header(t - 300)).valid).toBe(true);
    expect(check(body, header(t + 300)).valid).toBe(true);
  });

  it("refuses a stale or future timestamp, even correctly signed", () => {
    expect(check(body, header(t - 301))).toEqual({
      valid: false,
      error: "Signature timestamp is outside the allowed window",
    });
    expect(check(body, header(t + 301)).valid).toBe(false);
    // A replay of a fresh delivery an hour later.
    expect(check(body, header(), new Date(now.getTime() + 3_600_000)).valid).toBe(false);
  });

  it("refuses a body signed with another secret", () => {
    expect(check(body, header(t, "whsec_another"))).toEqual({
      valid: false,
      error: "Signature verification failed",
    });
  });

  it("refuses a tampered body, and a signature moved to another timestamp", () => {
    expect(check(`${body} `, header()).valid).toBe(false);
    const signature = yagoutPaySignature(secret, t, body);
    expect(check(body, `t=${t - 1},v1=${signature}`).valid).toBe(false);
  });

  it.each([undefined, "", "v1=abc", `t=${t}`, `t=${t},v1=xyz`, `v1=${"a".repeat(64)},t=${t}`])(
    "refuses the header %j",
    (value) => {
      expect(check(body, value).valid).toBe(false);
    },
  );

  it("refuses everything without a secret", () => {
    expect(
      verifyYagoutPaySignature(body, header(t, ""), { secret: "", now, toleranceSeconds: 300 })
        .valid,
    ).toBe(false);
  });
});
