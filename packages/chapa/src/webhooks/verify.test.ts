import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { verifyWebhookSignature } from "./verify";

const secret = "test-webhook-secret";
const body = JSON.stringify({ merchant_reference: "FLM-1", status: "success", amount: "110000" });
const sign = (raw: string | Uint8Array, key = secret) =>
  createHmac("sha256", key).update(raw).digest("hex");

describe("verifyWebhookSignature", () => {
  it("accepts the hex HMAC-SHA256 of the raw body, with or without sha256=", () => {
    expect(verifyWebhookSignature(body, sign(body), secret)).toEqual({ valid: true });
    expect(verifyWebhookSignature(body, `sha256=${sign(body)}`, secret)).toEqual({ valid: true });
    expect(verifyWebhookSignature(body, sign(body).toUpperCase(), secret)).toEqual({ valid: true });
  });

  it("accepts the body as bytes", () => {
    const bytes = new TextEncoder().encode(body);
    expect(verifyWebhookSignature(bytes, sign(body), secret)).toEqual({ valid: true });
  });

  it("refuses a tampered body", () => {
    const tampered = body.replace("110000", "11000000");
    expect(verifyWebhookSignature(tampered, sign(body), secret).valid).toBe(false);
    expect(verifyWebhookSignature(`${body} `, sign(body), secret).valid).toBe(false);
  });

  it("refuses a body signed with another secret", () => {
    expect(verifyWebhookSignature(body, sign(body, "another-secret"), secret)).toEqual({
      valid: false,
      error: "Signature verification failed",
    });
  });

  it.each([undefined, null, "", "  ", "abc", "z".repeat(64)])("refuses the header %j", (header) => {
    expect(verifyWebhookSignature(body, header, secret).valid).toBe(false);
  });

  it("refuses everything when no secret is configured", () => {
    expect(verifyWebhookSignature(body, sign(body, ""), "")).toEqual({
      valid: false,
      error: "Webhook secret is not configured",
    });
  });
});
