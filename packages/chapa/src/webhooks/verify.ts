import { createHmac, timingSafeEqual } from "node:crypto";

export type WebhookVerificationResult =
  | { readonly valid: true }
  | { readonly valid: false; readonly error: string };

/** The header that decides. Chapa's `chapa-signature` signs only the secret and is ignored. */
export const CHAPA_SIGNATURE_HEADER = "x-chapa-signature";

/**
 * Checks Chapa's `x-chapa-signature`: the hex HMAC-SHA256 of the raw body
 * bytes with the webhook secret. Pass the bytes exactly as received: a body
 * that was parsed and serialised again does not match.
 */
export function verifyWebhookSignature(
  rawBody: string | Uint8Array,
  signatureHeader: string | undefined | null,
  secret: string,
): WebhookVerificationResult {
  if (secret === "") return { valid: false, error: "Webhook secret is not configured" };
  if (!signatureHeader || signatureHeader.trim() === "") {
    return { valid: false, error: "Missing webhook signature header" };
  }
  const signature = signatureHeader.trim().replace(/^sha256=/i, "");
  if (!/^[a-f0-9]{64}$/i.test(signature)) {
    return { valid: false, error: "Invalid signature format (must be 64-character hex)" };
  }
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  return timingSafeEqual(Buffer.from(signature, "hex"), expected)
    ? { valid: true }
    : { valid: false, error: "Signature verification failed" };
}
