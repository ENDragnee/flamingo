import { createHmac } from "node:crypto";
import { CHAPA_BASE_URL, ChapaPaymentProvider, createChapaClient } from "@waldo/chapa";
import type { GatewayMethod, PaymentProvider as ProviderName } from "@waldo/contracts";
import type { Payments } from "@waldo/core/billing";
import {
  createPaymentRegistry,
  createSimulatedProvider,
  type PaymentRegistryEntry,
  type SimulatedProviderControl,
} from "@waldo/payments";
import {
  createYagoutPayClient,
  YAGOUTPAY_LIVE_BASE_URL,
  YAGOUTPAY_SANDBOX_BASE_URL,
  YagoutPayPaymentProvider,
} from "@waldo/yagoutpay";
import { env } from "@/env";
import type { ServerEnv } from "@/env-schema";
import { clock } from "./clock";

/** How long the app waits for a guest before a charge expires, for Chapa and YagoutPay. */
const CHARGE_TIMEOUT_SECONDS = 180;
/** One request to a provider; a slower answer counts as the provider being unavailable. */
const REQUEST_TIMEOUT_MS = 10_000;
/** The v2 prototype's prompt (EPIC-04/D11): 90 s on the guest's phone, answered after 4 s. */
const SIMULATED_PROMPT_SECONDS = 90;
const SIMULATED_ANSWER_SECONDS = 4;

/**
 * Each provider's own code for a gateway method (EPIC-04/D12). `null`: it
 * does not take the method. YagoutPay's `CBE-MB` is CBE Birr (the user
 * confirmed it, 2026-12-27); it answers with a PRN the guest enters in the
 * CBE Birr app (`payment_code`). Card is YagoutPay's `MASTERCARD`, whose
 * direct pay answers with a card form (DEC-0043); Chapa's port has no card.
 */
const WALLET_CODES: Record<ProviderName, Record<GatewayMethod, string | null>> = {
  chapa: { card: null, telebirr: "telebirr", cbe_birr: "cbebirr" },
  yagoutpay: { card: "MASTERCARD", telebirr: "TELEBIRR", cbe_birr: "CBE-MB" },
  simulated: { card: "card", telebirr: "telebirr", cbe_birr: "cbe_birr" },
};

type PaymentSettings = Pick<
  ServerEnv,
  | "BETTER_AUTH_URL"
  | "BETTER_AUTH_SECRET"
  | "CHAPA_ENABLED"
  | "CHAPA_SECRET_KEY"
  | "CHAPA_WEBHOOK_SECRET"
  | "YAGOUTPAY_ENABLED"
  | "YAGOUTPAY_CLIENT_ID"
  | "YAGOUTPAY_CLIENT_SECRET"
  | "YAGOUTPAY_WEBHOOK_SECRET"
  | "YAGOUTPAY_SANDBOX"
  | "PAYMENTS_SIMULATED_ENABLED"
>;

/** The secret the simulated provider signs its webhooks with, derived from the auth secret. */
export function simulatedWebhookSecret(settings: Pick<ServerEnv, "BETTER_AUTH_SECRET">): string {
  return createHmac("sha256", settings.BETTER_AUTH_SECRET)
    .update("flamingo:payments:simulated-webhook")
    .digest("hex");
}

/**
 * Builds the providers once (EPIC-04/D12, DEC-0041): Chapa and YagoutPay
 * when switched on (`env-schema` then requires their keys), and the
 * simulated provider, always built so its charges can still be verified,
 * but taking new charges only when `PAYMENTS_SIMULATED_ENABLED` is on.
 * The registry is the port `core` sees; the adapters stay here, in the
 * composition root.
 */
export function buildPayments(settings: PaymentSettings, now: () => Date = () => clock.now()) {
  const appUrl = settings.BETTER_AUTH_URL.replace(/\/$/, "");
  const simulated = createSimulatedProvider({
    clock: now,
    promptSeconds: SIMULATED_PROMPT_SECONDS,
    answerAfterSeconds: SIMULATED_ANSWER_SECONDS,
    methods: [
      { code: "telebirr", displayName: "Telebirr", type: "mobile_money", action: "ussd_push" },
      // A one-time code, as Chapa answers for CBE Birr.
      { code: "cbe_birr", displayName: "CBE Birr", type: "mobile_money", action: "otp" },
      // A card form, as YagoutPay's MASTERCARD answers (DEC-0043). It goes by
      // the amount's last whole-birr digit: a tip of 1 to 5 ETB picks a failure.
      { code: "card", displayName: "Card", type: "card", action: "redirect" },
    ],
    webhookSecret: simulatedWebhookSecret(settings),
  });
  const entries: PaymentRegistryEntry[] = [
    { provider: simulated.provider, enabled: settings.PAYMENTS_SIMULATED_ENABLED },
  ];

  if (settings.CHAPA_ENABLED) {
    entries.push({
      enabled: true,
      provider: new ChapaPaymentProvider({
        client: createChapaClient({
          secretKey: settings.CHAPA_SECRET_KEY!,
          baseUrl: CHAPA_BASE_URL,
          timeoutMs: REQUEST_TIMEOUT_MS,
        }),
        webhookSecret: settings.CHAPA_WEBHOOK_SECRET!,
        chargeTimeoutSeconds: CHARGE_TIMEOUT_SECONDS,
        clock: now,
      }),
    });
  }
  if (settings.YAGOUTPAY_ENABLED) {
    const back = `${appUrl}/floor`;
    entries.push({
      enabled: true,
      provider: new YagoutPayPaymentProvider({
        client: createYagoutPayClient({
          clientId: settings.YAGOUTPAY_CLIENT_ID!,
          clientSecret: settings.YAGOUTPAY_CLIENT_SECRET!,
          baseUrl: settings.YAGOUTPAY_SANDBOX
            ? YAGOUTPAY_SANDBOX_BASE_URL
            : YAGOUTPAY_LIVE_BASE_URL,
          timeoutMs: REQUEST_TIMEOUT_MS,
          clock: now,
        }),
        webhookSecret: settings.YAGOUTPAY_WEBHOOK_SECRET!,
        chargeTimeoutSeconds: CHARGE_TIMEOUT_SECONDS,
        returnUrls: { successUrl: back, failUrl: back, cancelUrl: back },
        description: "Flamingo bill",
        clock: now,
      }),
    });
  }

  const payments: Payments = {
    registry: createPaymentRegistry(entries),
    walletCode: (provider, method) => WALLET_CODES[provider][method],
    callbackUrl: (provider) =>
      provider === "simulated" ? null : `${appUrl}/api/webhooks/payments/${provider}`,
  };
  return { payments, simulated: simulated.control };
}

const built = buildPayments(env);

/** The payment port `core` is given (`ChargeCtx.payments`, `GatewayCtx.payments`). */
export const payments: Payments = built.payments;

/**
 * Drives the simulated provider: tests and demos complete a charge, sign a
 * webhook or take the gateway down with it.
 */
export const simulatedPayments: SimulatedProviderControl = built.simulated;
