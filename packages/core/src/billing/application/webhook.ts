import type { PaymentProvider as ProviderName } from "@waldo/contracts";
import type { Prisma } from "@waldo/db";
import { InvalidSignatureError, type PaymentEvent, type RawWebhook } from "@waldo/payments";
import { err, newId, ok, type Result } from "@waldo/shared";
import type { DomainError } from "../../context";
import { providerOf, type GatewayCtx } from "./gateway";
import { refreshCharge, type SettleOutcome } from "./settle";

/** What a webhook led to. The provider is answered 200 whatever settlement decides. */
export interface WebhookReceipt {
  /** `duplicate`: the event was stored before, so nothing changed. */
  status: "stored" | "duplicate";
  /** What settlement decided, when the event named one of our charges. */
  settlement: SettleOutcome | null;
}

const NO_PROVIDER: DomainError = { code: "not_found", message: "No such payment provider" };
const BAD_SIGNATURE: DomainError = {
  code: "unauthenticated",
  message: "The webhook signature is not valid",
};
const MALFORMED: DomainError = { code: "validation", message: "The webhook body is not valid" };

/** Keys whose values are a phone number, redacted before the payload is stored (ARCH-009 §7). */
const PHONE_KEY = /phone|msisdn|mobile/i;

/**
 * `POST /api/webhooks/payments/{provider}` (EPIC-04/D8): the adapter checks
 * the signature (`InvalidSignatureError` → `unauthenticated`, 401), then
 * the event is stored as a `GatewayEvent`, phone redacted, before anything
 * acts on it, keyed by the provider's event id or a hash of the body: a
 * replay meets `(provider, eventKey)` and changes nothing. The body is
 * never trusted: the charge it names is verified with the provider and the
 * answer goes to `settleCharge`. An event that could not be verified stays
 * unprocessed, and the sweep tries again.
 */
export async function receiveWebhook(
  ctx: GatewayCtx,
  provider: ProviderName,
  raw: RawWebhook,
): Promise<Result<WebhookReceipt, DomainError>> {
  const built = providerOf(ctx.payments, provider);
  if (!built) return err(NO_PROVIDER);
  let event: PaymentEvent | null;
  try {
    event = built.parseWebhook(raw);
  } catch (error) {
    if (error instanceof InvalidSignatureError) return err(BAD_SIGNATURE);
    return err(MALFORMED);
  }

  const text =
    typeof raw.rawBody === "string" ? raw.rawBody : new TextDecoder().decode(raw.rawBody);
  const charge =
    event === null
      ? null
      : await ctx.db.gatewayCharge.findUnique({
          where: { txRef: event.reference },
          select: { id: true, provider: true },
        });
  const chargeId = charge && charge.provider === provider ? charge.id : null;
  const now = ctx.clock.now();
  const { count } = await ctx.db.gatewayEvent.createMany({
    data: {
      id: newId(),
      provider,
      eventKey: event?.eventId ?? (await sha256(text)),
      chargeId,
      payload: redacted(text),
      receivedAt: now,
      // Nothing to settle: authentic, but not about one of our charges.
      ...(chargeId === null && {
        processedAt: now,
        error: event === null ? "not_a_charge" : "no_such_charge",
      }),
    },
    skipDuplicates: true,
  });
  if (count === 0) return ok({ status: "duplicate", settlement: null });
  if (chargeId === null) return ok({ status: "stored", settlement: null });

  const settled = await refreshCharge(ctx, chargeId);
  return ok({ status: "stored", settlement: settled.outcome });
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The body as JSON with every phone number replaced, or a note when it is not JSON. */
export function redacted(text: string): Prisma.InputJsonValue {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { unparsed: true, length: text.length };
  }
  const walk = (value: unknown, key: string | null): unknown => {
    if (key !== null && PHONE_KEY.test(key) && value !== null && typeof value !== "object") {
      return "[redacted]";
    }
    if (Array.isArray(value)) return value.map((item) => walk(item, null));
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k)]));
    }
    return value;
  };
  return (walk(body, null) ?? {}) as Prisma.InputJsonValue;
}
