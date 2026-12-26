import { createHmac } from "node:crypto";

import type { RawWebhook } from "@waldo/payments";
import { http, HttpResponse } from "msw";

export const FAKE_CHAPA_BASE_URL = "https://chapa.fake.test/v2";
/** Signs webhooks. Made up for the tests; never a real key. */
export const FAKE_CHAPA_WEBHOOK_SECRET = "fake-chapa-webhook-secret";
export const FAKE_CHAPA_SECRET_KEY = "CHASECK_TEST-fake-secret-key";
/** The code the fake sends for OTP direct charges. */
export const FAKE_CHAPA_OTP = "123456";
/** A method the fake answers with `auth_type: OTP`; any other is USSD. */
export const FAKE_CHAPA_OTP_METHOD = "cbebirr";

interface FakePayment {
  merchantReference: string;
  chapaReference: string;
  amount: number;
  serviceFee: number;
  status: string;
  reason: string | null;
  paymentMethod: string;
  otp: string | null;
}

const NOT_FOUND = {
  status: "error",
  message: "Payment not found",
  error: { code: "NOT_FOUND", details: null },
};

const wallet = (name: string, slug: string, over: Record<string, unknown> = {}) => ({
  name,
  slug,
  is_mobile_money: true,
  can_process_payments: true,
  can_process_direct_charge: true,
  supported_currencies: { ETB: { countries: { ET: { is_enabled: true } } } },
  ...over,
});

/** What `GET /payments/methods` answers: two wallets we can charge directly, and four we cannot. */
export const FAKE_CHAPA_METHODS = [
  wallet("Telebirr", "telebirr"),
  wallet("Card", "card", { is_mobile_money: false, can_process_direct_charge: false }),
  wallet("Paused wallet", "paused", { can_process_payments: false }),
  wallet("Dollar wallet", "dollar", {
    supported_currencies: { USD: { countries: { US: { is_enabled: true } } } },
  }),
  wallet("Closed wallet", "closed", {
    supported_currencies: { ETB: { countries: { ET: { is_enabled: false } } } },
  }),
  wallet("CBE Birr", FAKE_CHAPA_OTP_METHOD, { is_mobile_money: false }),
];

export function signChapa(rawBody: string, secret = FAKE_CHAPA_WEBHOOK_SECRET): RawWebhook {
  return {
    headers: { "x-chapa-signature": createHmac("sha256", secret).update(rawBody).digest("hex") },
    rawBody,
  };
}

/**
 * An in-memory Chapa API v2, served to `fetch` through msw: direct charge,
 * its validation, verify and the methods list, with the fields and errors
 * Chapa's v2 documentation shows. Amounts are santim.
 */
export class FakeChapa {
  private readonly payments = new Map<string, FakePayment>();
  private sequence = 0;
  private down = false;
  /** Every request, in order, with its headers and parsed body. */
  readonly requests: Array<{ method: string; path: string; headers: Headers; body: unknown }> = [];
  /** The fee Chapa reports on a success (the merchant pays it, so `amount` is the price). */
  serviceFee = 300;
  /** The times in the answer to a direct charge; the default is Chapa's example. */
  promptTimes: { created_at: string | null; expires_at: string | null } = {
    created_at: "2026-12-01T10:00:00Z",
    expires_at: "2026-12-01T10:05:00Z",
  };
  /** When set, the next request is answered with this instead. */
  nextAnswer: { status: number; body: unknown } | null = null;

  readonly handlers = [
    http.all(`${FAKE_CHAPA_BASE_URL}/*`, async ({ request }) => {
      if (this.down) return HttpResponse.error();
      const url = new URL(request.url);
      const path = url.pathname.replace(/^\/v2/, "");
      const text = await request.text();
      const body: unknown = text ? JSON.parse(text) : null;
      this.requests.push({ method: request.method, path, headers: request.headers, body });
      const forced = this.nextAnswer;
      if (forced !== null) {
        this.nextAnswer = null;
        return HttpResponse.json(forced.body as Record<string, unknown>, { status: forced.status });
      }
      return this.route(request.method, path, body as Record<string, string>, request.headers);
    }),
  ];

  private route(method: string, path: string, body: Record<string, string>, headers: Headers) {
    if (headers.get("authorization") !== `Bearer ${FAKE_CHAPA_SECRET_KEY}`) {
      return HttpResponse.json(
        { status: "error", message: "Invalid API key", error: { code: "UNAUTHORIZED" } },
        { status: 401 },
      );
    }
    if (method === "POST" && path === "/payments/direct") {
      if (!headers.get("idempotency-key")) {
        return HttpResponse.json(
          {
            status: "error",
            message: "Idempotency-Key header is required",
            error: { code: "MISSING_REQUIRED_FIELD" },
          },
          { status: 400 },
        );
      }
      if (this.payments.has(body.merchant_reference ?? "")) {
        return HttpResponse.json(
          {
            status: "error",
            message: "Merchant reference has been used before",
            error: { code: "INVALID_STATE" },
          },
          { status: 409 },
        );
      }
      this.sequence += 1;
      const otp = body.payment_method === FAKE_CHAPA_OTP_METHOD;
      const payment: FakePayment = {
        merchantReference: body.merchant_reference ?? "",
        chapaReference: `CHFAKE${this.sequence}`,
        amount: Number(body.amount),
        serviceFee: this.serviceFee,
        status: "pending",
        reason: null,
        paymentMethod: body.payment_method ?? "",
        otp: otp ? FAKE_CHAPA_OTP : null,
      };
      this.payments.set(payment.merchantReference, payment);
      return HttpResponse.json({
        status: "success",
        message: "Direct charge initialized",
        data: {
          auth_type: otp ? "OTP" : "USSD",
          chapa_reference: payment.chapaReference,
          payment_status: "PENDING",
          request_id: `req_${this.sequence}`,
          ...this.promptTimes,
        },
      });
    }
    if (method === "POST" && path === "/payments/direct/validate") {
      const payment = this.find(body.reference ?? "");
      if (!payment) return HttpResponse.json(NOT_FOUND, { status: 404 });
      if (payment.otp === null || body.otp !== payment.otp) {
        return HttpResponse.json(
          { status: "error", message: "Invalid OTP", error: { code: "INVALID_VALUE" } },
          { status: 400 },
        );
      }
      if (payment.status === "pending") payment.status = "success";
      return HttpResponse.json({ status: "success", message: "ok", data: this.view(payment) });
    }
    if (method === "GET" && path === "/payments/methods") {
      return HttpResponse.json({ status: "success", message: "ok", data: FAKE_CHAPA_METHODS });
    }
    const verify = /^\/payments\/([^/]+)\/verify$/.exec(path);
    if (method === "GET" && verify) {
      const payment = this.find(decodeURIComponent(verify[1] ?? ""));
      if (!payment) return HttpResponse.json(NOT_FOUND, { status: 404 });
      return HttpResponse.json({
        status: "success",
        message: "Payment verification result",
        data: this.view(payment),
      });
    }
    return HttpResponse.json({ status: "failed", message: `No route ${path}` }, { status: 404 });
  }

  find(reference: string): FakePayment | undefined {
    return (
      this.payments.get(reference) ??
      [...this.payments.values()].find((p) => p.chapaReference === reference)
    );
  }

  setStatus(reference: string, status: string, reason: string | null = null): void {
    const payment = this.find(reference);
    if (!payment) throw new Error(`Fake Chapa has no payment ${reference}`);
    payment.status = status;
    payment.reason = reason;
  }

  /** Charge another amount than asked for (a tampered payment). */
  setAmount(reference: string, amount: number): void {
    const payment = this.find(reference);
    if (!payment) throw new Error(`Fake Chapa has no payment ${reference}`);
    payment.amount = amount;
  }

  outage(): void {
    this.down = true;
  }

  /** The payment webhook Chapa sends, flat as v2 sends it, with string amounts. */
  webhook(reference: string, secret = FAKE_CHAPA_WEBHOOK_SECRET): RawWebhook {
    const payment = this.find(reference);
    if (!payment) throw new Error(`Fake Chapa has no payment ${reference}`);
    return signChapa(
      JSON.stringify({
        webhook_type: "payment",
        event: payment.status === "success" ? "payment.success" : "payment.status_changed",
        mode: "live",
        ...this.view(payment),
        status: payment.status,
        amount: String(payment.amount),
        service_fee: String(payment.serviceFee),
      }),
      secret,
    );
  }

  /** The payment as verify answers it. */
  private view(payment: FakePayment) {
    return {
      status: payment.status.toUpperCase(),
      currency: "ETB",
      amount: payment.amount,
      service_fee: payment.serviceFee,
      merchant_reference: payment.merchantReference,
      chapa_reference: payment.chapaReference,
      payment_method: payment.paymentMethod,
      ...(payment.reason === null ? {} : { reason: payment.reason }),
      created_at: "2026-12-01T10:00:00Z",
      updated_at: "2026-12-01T10:05:00Z",
    };
  }
}
