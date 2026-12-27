import type { RawWebhook } from "@waldo/payments";
import { http, HttpResponse } from "msw";

import { yagoutPaySignature } from "../webhooks/signature";

export const FAKE_YAGOUTPAY_BASE_URL = "https://yagoutpay.fake.test/api/sandbox/v1";
/** Made up for the tests; never real keys. */
export const FAKE_YAGOUTPAY_CLIENT_ID = "yp_pk_test_fake";
export const FAKE_YAGOUTPAY_CLIENT_SECRET = "yp_sk_test_fake";
export const FAKE_YAGOUTPAY_WEBHOOK_SECRET = "whsec_fake_test_secret";

interface FakeSession {
  sessionId: string;
  requestId: string;
  /** As YagoutPay holds it: decimal ETB. */
  amount: number;
  status: string;
  paymentMethod: string | null;
  customerPhone: string | null;
  failureReason: string | null;
}

const error = (status: number, code: string, message: string) =>
  HttpResponse.json({ success: false, error: code, message }, { status });

/**
 * An in-memory YagoutPay checkout API, served to `fetch` through msw: the
 * token, sessions, direct pay and status by request id, with the fields and
 * error codes YagoutPay's docs show. Amounts are decimal ETB.
 */
export class FakeYagoutPay {
  private readonly sessions = new Map<string, FakeSession>();
  private tokens = 0;
  private down = false;
  /** Every request, in order, with its headers and parsed body. */
  readonly requests: Array<{ method: string; path: string; headers: Headers; body: unknown }> = [];
  /** The token's life the fake announces. */
  expiresIn = 3_600;
  /** Tokens the fake still accepts; a test can revoke them. */
  readonly validTokens = new Set<string>();
  /** When set, the next non-token request is answered with this instead. */
  nextAnswer: { status: number; body: unknown; headers?: Record<string, string> } | null = null;

  constructor(private readonly clock: () => Date) {}

  readonly handlers = [
    http.all(`${FAKE_YAGOUTPAY_BASE_URL}/*`, async ({ request }) => {
      if (this.down) return HttpResponse.error();
      const path = new URL(request.url).pathname.replace(/^\/api\/sandbox\/v1/, "");
      const text = await request.text();
      const body: unknown = text ? JSON.parse(text) : null;
      this.requests.push({ method: request.method, path, headers: request.headers, body });
      if (request.method === "POST" && path === "/auth/token") return this.token(body);
      const forced = this.nextAnswer;
      if (forced !== null) {
        this.nextAnswer = null;
        return HttpResponse.json(forced.body as Record<string, unknown>, {
          status: forced.status,
          headers: forced.headers ?? {},
        });
      }
      const bearer = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
      if (!this.validTokens.has(bearer))
        return error(401, "unauthorized", "Missing or expired token");
      return this.route(request.method, path, body as Record<string, unknown>);
    }),
  ];

  /** How many tokens were issued. */
  get tokensIssued(): number {
    return this.tokens;
  }

  private token(body: unknown) {
    const { client_id, client_secret } = (body ?? {}) as Record<string, unknown>;
    if (client_id !== FAKE_YAGOUTPAY_CLIENT_ID || client_secret !== FAKE_YAGOUTPAY_CLIENT_SECRET) {
      return error(401, "invalid_credentials", "Wrong keys");
    }
    this.tokens += 1;
    const token = `ypat_fake_${this.tokens}`;
    this.validTokens.add(token);
    return HttpResponse.json({
      token_type: "Bearer",
      access_token: token,
      expires_in: this.expiresIn,
      expires_at: "2026-12-26 19:00:00",
      merchantBusinessId: "YPM-FAKE",
    });
  }

  private route(method: string, path: string, body: Record<string, unknown>) {
    if (method === "POST" && path === "/checkout/sessions") {
      const requestId = String(body.requestId ?? "");
      if (typeof body.amount !== "number" || body.amount < 1) {
        return error(400, "validation_error", "Bad amount");
      }
      // Optional while the merchant's "Phone required" is off, as here.
      const phone = body.customerPhone === undefined ? null : String(body.customerPhone);
      if (phone !== null && !/^(?:0|251)[79]\d{8}$/.test(phone))
        return error(400, "invalid_mobile", "Invalid mobile");
      const existing = this.sessions.get(requestId);
      const session: FakeSession = existing ?? {
        sessionId: `cs_fake_${this.sessions.size + 1}`,
        requestId,
        amount: body.amount,
        status: "open",
        paymentMethod: null,
        customerPhone: phone,
        failureReason: null,
      };
      this.sessions.set(requestId, session);
      return HttpResponse.json({
        success: true,
        data: {
          ...this.view(session),
          checkoutUrl: `https://yagoutpay.fake.test/checkout/${session.sessionId}?t=x`,
          phoneRequired: false,
          secondsRemaining: 600,
          methods: [{ code: "TELEBIRR" }, { code: "CBE-MB" }],
        },
      });
    }
    const pay = /^\/checkout\/sessions\/([^/]+)\/pay$/.exec(path);
    if (method === "POST" && pay) {
      const session = [...this.sessions.values()].find((s) => s.sessionId === pay[1]);
      if (!session) return error(404, "not_found", "Unknown session");
      if (["completed", "failed", "expired", "cancelled"].includes(session.status)) {
        return HttpResponse.json(
          {
            success: false,
            error: "terminal",
            message: "Session finished",
            data: { status: session.status },
          },
          { status: 409 },
        );
      }
      if (session.status === "pending") return error(409, "payment_in_progress", "Poll instead");
      const code = String(body.paymentMethod ?? "");
      if (!["TELEBIRR", "CBE-MB", "DASHEN-SUPERAPP", "MASTERCARD"].includes(code)) {
        return error(400, "unsupported_method", "Payment method not available");
      }
      // Every method but the card form needs a phone, on the pay or the session.
      if (code !== "MASTERCARD" && body.customerPhone === undefined && !session.customerPhone) {
        return error(400, "customer_phone_required", "Customer phone is required");
      }
      session.status = "pending";
      session.paymentMethod = code;
      return HttpResponse.json({
        success: true,
        data: {
          status: "pending",
          ...(code === "CBE-MB" ? { paymentCode: "4400123456" } : {}),
          ...(code === "MASTERCARD" ? { formUrl: "https://yagoutpay.fake.test/card/form" } : {}),
        },
      });
    }
    const byRequest = /^\/checkout\/sessions\/by-request\/([^/]+)$/.exec(path);
    if (method === "GET" && byRequest) {
      const session = this.sessions.get(decodeURIComponent(byRequest[1] ?? ""));
      if (!session) return error(404, "not_found", "Unknown session");
      return HttpResponse.json({ success: true, data: this.view(session) });
    }
    return error(404, "not_found", `No route ${path}`);
  }

  private view(session: FakeSession) {
    return {
      sessionId: session.sessionId,
      requestId: session.requestId,
      amount: session.amount,
      currency: "ETB",
      status: session.status,
      customerPhone: session.customerPhone,
      paymentMethod: session.paymentMethod,
      expiresAt: "2026-12-26T18:10:00+00:00",
      ...(session.status.toLowerCase() === "completed"
        ? { paidAt: "2026-12-26T18:00:07+00:00" }
        : {}),
      ...(session.failureReason === null ? {} : { failureReason: session.failureReason }),
    };
  }

  find(requestId: string): FakeSession | undefined {
    return this.sessions.get(requestId);
  }

  setStatus(requestId: string, status: string, failureReason: string | null = null): void {
    const session = this.sessions.get(requestId);
    if (!session) throw new Error(`Fake YagoutPay has no session ${requestId}`);
    session.status = status;
    session.failureReason = failureReason;
  }

  /** Charge another amount than asked for (a tampered session), in decimal ETB. */
  setAmount(requestId: string, amount: number): void {
    const session = this.sessions.get(requestId);
    if (!session) throw new Error(`Fake YagoutPay has no session ${requestId}`);
    session.amount = amount;
  }

  outage(): void {
    this.down = true;
  }

  /** The webhook YagoutPay sends, signed at `at` (default: the clock's now). */
  webhook(
    requestId: string,
    options: { secret?: string; at?: Date; type?: string } = {},
  ): RawWebhook {
    const session = this.sessions.get(requestId);
    if (!session) throw new Error(`Fake YagoutPay has no session ${requestId}`);
    const type =
      options.type ??
      (session.status === "completed"
        ? "payment.succeeded"
        : session.status === "cancelled"
          ? "checkout.cancelled"
          : session.status === "failed"
            ? "payment.failed"
            : "payment.pending");
    const rawBody = JSON.stringify({
      id: `evt_${session.sessionId}_${session.status}`,
      type,
      createdAt: "2026-12-26T18:00:07+00:00",
      data: {
        sessionId: session.sessionId,
        requestId: session.requestId,
        status: session.status,
        amount: session.amount,
        currency: "ETB",
        paymentMethod: session.paymentMethod,
      },
    });
    const t = Math.floor((options.at ?? this.clock()).getTime() / 1_000);
    const secret = options.secret ?? FAKE_YAGOUTPAY_WEBHOOK_SECRET;
    return {
      headers: {
        "content-type": "application/json",
        "x-yagoutpay-signature": `t=${t},v1=${yagoutPaySignature(secret, t, rawBody)}`,
        "x-yagoutpay-timestamp": String(t),
        "x-yagoutpay-event": type,
        "x-yagoutpay-delivery": `evt_${session.sessionId}_${session.status}`,
      },
      rawBody,
    };
  }
}
