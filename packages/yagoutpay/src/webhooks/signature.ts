import { createHmac, timingSafeEqual } from "node:crypto";

/** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "{t}.{rawBody}">`. */
export const YAGOUTPAY_SIGNATURE_HEADER = "x-yagoutpay-signature";
/** YagoutPay's delivery id (`evt_…`), the same on every retry of one event. */
export const YAGOUTPAY_DELIVERY_HEADER = "x-yagoutpay-delivery";
/** YagoutPay's documented window: a signature more than 5 minutes off is refused. */
export const YAGOUTPAY_SIGNATURE_TOLERANCE_SECONDS = 300;

export type SignatureCheck =
  | { readonly valid: true; readonly timestamp: number }
  | { readonly valid: false; readonly error: string };

const HEADER_FORMAT = /^t=(\d+),v1=([a-f0-9]{64})$/;

function bytesOf(rawBody: string | Uint8Array): Buffer {
  return typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : Buffer.from(rawBody);
}

/** The `v1` of a body at a time: lowercase hex HMAC-SHA256 of `"{t}.{rawBody}"`. */
export function yagoutPaySignature(
  secret: string,
  timestamp: number,
  rawBody: string | Uint8Array,
): string {
  return createHmac("sha256", secret)
    .update(Buffer.concat([Buffer.from(`${timestamp}.`, "utf8"), bytesOf(rawBody)]))
    .digest("hex");
}

/**
 * Checks `X-YagoutPay-Signature` against the raw body bytes exactly as
 * received, and refuses a timestamp more than `toleranceSeconds` from `now`
 * either way, so an old delivery cannot be replayed.
 */
export function verifyYagoutPaySignature(
  rawBody: string | Uint8Array,
  header: string | undefined | null,
  options: { readonly secret: string; readonly now: Date; readonly toleranceSeconds: number },
): SignatureCheck {
  if (options.secret === "") return { valid: false, error: "Webhook secret is not configured" };
  const match = HEADER_FORMAT.exec(header?.trim().toLowerCase() ?? "");
  if (match === null) return { valid: false, error: "Missing or malformed signature header" };
  const timestamp = Number(match[1]);
  const skew = Math.abs(options.now.getTime() / 1_000 - timestamp);
  if (!(skew <= options.toleranceSeconds)) {
    return { valid: false, error: "Signature timestamp is outside the allowed window" };
  }
  const expected = Buffer.from(yagoutPaySignature(options.secret, timestamp, rawBody), "hex");
  return timingSafeEqual(Buffer.from(match[2] ?? "", "hex"), expected)
    ? { valid: true, timestamp }
    : { valid: false, error: "Signature verification failed" };
}
