import { createHmac } from "node:crypto";
import type { ChargeView, StartCharge } from "@waldo/contracts";
import { GET, POST } from "@/app/api/[[...route]]/route";
import { db } from "@/server/db";
import { simulatedPayments, simulatedWebhookSecret } from "@/server/payments";
import { ORIGIN } from "./helpers";
import { call, dataOf } from "./service-helpers";

/** Gateway charges (FEATURE-0410) requests, with the simulated provider. */

/**
 * Phones whose last digit picks the simulated outcome (EPIC-04/D11): any
 * other digit succeeds four seconds after the start.
 */
export const PHONE = {
  pays: "0911 234 566",
  wrongPin: "0911234561",
  declines: "0911234563",
  noAnswer: "0911234564",
  gatewayDown: "0911234565",
} as const;

export const startCharge = (partId: string, input: StartCharge, cookie: string, key?: string) =>
  call("POST", `/api/v1/bill-parts/${partId}/charges`, cookie, input, key);
export const pollCharge = (id: string, cookie: string) =>
  call("GET", `/api/v1/charges/${id}`, cookie);
export const cancelCharge = (id: string, cookie: string) =>
  call("POST", `/api/v1/charges/${id}/cancel`, cookie);
export const enterCode = (id: string, code: string, cookie: string) =>
  call("POST", `/api/v1/charges/${id}/otp`, cookie, { code });

export async function chargeOf(response: Response): Promise<ChargeView> {
  return dataOf<ChargeView>(response);
}

/** The charge's references, for the simulated provider's control. */
export async function refOf(chargeId: string) {
  const row = await db.gatewayCharge.findUniqueOrThrow({
    where: { id: chargeId },
    select: { txRef: true, providerRef: true },
  });
  return { reference: row.txRef, providerReference: row.providerRef };
}

/** A webhook to the mounted route, as the provider sends it. */
export function webhook(
  provider: string,
  body: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return POST(
    new Request(`${ORIGIN}/api/webhooks/payments/${provider}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body,
    }),
  );
}

/** The simulated provider's webhook for the charge as it stands now, correctly signed. */
export async function signedWebhook(chargeId: string): Promise<Response> {
  const raw = simulatedPayments.signedWebhook(await refOf(chargeId));
  return webhook("simulated", String(raw.rawBody), raw.headers as Record<string, string>);
}

/** Any body, signed with the simulated provider's secret: what a forger with the key could send. */
export function signed(body: unknown): { body: string; headers: Record<string, string> } {
  const text = JSON.stringify(body);
  const secret = simulatedWebhookSecret({ BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET! });
  return {
    body: text,
    headers: { "x-simulated-signature": createHmac("sha256", secret).update(text).digest("hex") },
  };
}

/** Runs the `charges-sweep` job as the scheduler does. */
export async function sweep(): Promise<Record<string, unknown>> {
  const response = await GET(
    new Request(`${ORIGIN}/api/cron/charges-sweep`, {
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    }),
  );
  if (response.status !== 200) throw new Error(`charges-sweep answered ${response.status}`);
  return dataOf<Record<string, unknown>>(response);
}
