import { delay, http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import {
  FAKE_YAGOUTPAY_BASE_URL,
  FAKE_YAGOUTPAY_CLIENT_ID,
  FAKE_YAGOUTPAY_CLIENT_SECRET,
  FakeYagoutPay,
} from "../__tests__/fake-yagoutpay";
import { useMswServer } from "../__tests__/server";
import { YAGOUTPAY_LIVE_BASE_URL, YAGOUTPAY_SANDBOX_BASE_URL } from "../config";
import { createYagoutPayClient, YagoutPayApiError } from "./yagoutpay-client";

const server = useMswServer();

function build(options: { timeoutMs?: number; clientSecret?: string } = {}) {
  let now = new Date("2026-12-26T18:00:00Z").getTime();
  const clock = () => new Date(now);
  const yagoutpay = new FakeYagoutPay(clock);
  server.use(...yagoutpay.handlers);
  const client = createYagoutPayClient({
    clientId: FAKE_YAGOUTPAY_CLIENT_ID,
    clientSecret: options.clientSecret ?? FAKE_YAGOUTPAY_CLIENT_SECRET,
    baseUrl: FAKE_YAGOUTPAY_BASE_URL,
    timeoutMs: options.timeoutMs ?? 5_000,
    clock,
  });
  return {
    yagoutpay,
    client,
    advance(seconds: number) {
      now += seconds * 1_000;
    },
  };
}

const session = {
  requestId: "FLM-1",
  amountSantim: 110_050,
  successUrl: "https://app.example.test/pay/success",
  failUrl: "https://app.example.test/pay/fail",
  cancelUrl: "https://app.example.test/pay/cancel",
  customerPhone: "251911234567",
};

const errorOf = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => error,
  );

describe("YagoutPayClient", () => {
  it("names the live and sandbox base URLs", () => {
    expect(YAGOUTPAY_LIVE_BASE_URL).toBe("https://portal.yagoutpay.com/api/v1");
    expect(YAGOUTPAY_SANDBOX_BASE_URL).toBe("https://portal.yagoutpay.com/api/sandbox/v1");
  });

  describe("the token", () => {
    it("asks for it with the keys as JSON, and sends it as a Bearer token", async () => {
      const { yagoutpay, client } = build();
      await client.createSession(session);
      const [token, call] = yagoutpay.requests;
      expect(token).toMatchObject({ method: "POST", path: "/auth/token" });
      expect(token?.headers.get("content-type")).toBe("application/json");
      expect(token?.headers.get("authorization")).toBeNull();
      expect(token?.body).toEqual({
        client_id: FAKE_YAGOUTPAY_CLIENT_ID,
        client_secret: FAKE_YAGOUTPAY_CLIENT_SECRET,
      });
      expect(call?.headers.get("authorization")).toBe("Bearer ypat_fake_1");
    });

    it("reuses the token on a second call", async () => {
      const { yagoutpay, client } = build();
      await client.createSession(session);
      await client.getSessionByRequestId("FLM-1");
      expect(yagoutpay.tokensIssued).toBe(1);
      expect(yagoutpay.requests.map((r) => r.path)).toEqual([
        "/auth/token",
        "/checkout/sessions",
        "/checkout/sessions/by-request/FLM-1",
      ]);
    });

    it("renews it shortly before it ends, by expires_in", async () => {
      const { yagoutpay, client, advance } = build();
      await client.accessToken();
      advance(3_600 - 61);
      expect(await client.accessToken()).toBe("ypat_fake_1");
      advance(1);
      expect(await client.accessToken()).toBe("ypat_fake_2");
      expect(yagoutpay.tokensIssued).toBe(2);
    });

    it("asks once when calls need a token at the same time", async () => {
      const { yagoutpay, client } = build();
      await Promise.all([client.accessToken(), client.accessToken(), client.accessToken()]);
      expect(yagoutpay.tokensIssued).toBe(1);
    });

    it("asks for a new token once when YagoutPay no longer takes the cached one", async () => {
      const { yagoutpay, client } = build();
      await client.createSession(session);
      yagoutpay.validTokens.clear();
      expect((await client.getSessionByRequestId("FLM-1")).sessionId).toBe("cs_fake_1");
      expect(yagoutpay.tokensIssued).toBe(2);
    });

    it("fails with invalid_credentials for wrong keys, without retrying", async () => {
      const { yagoutpay, client } = build({ clientSecret: "yp_sk_test_wrong" });
      expect(await errorOf(client.createSession(session))).toMatchObject({
        statusCode: 401,
        code: "invalid_credentials",
      });
      expect(yagoutpay.requests).toHaveLength(1);
    });
  });

  describe("sessions", () => {
    it("creates one with the amount as exact decimal ETB", async () => {
      const { yagoutpay, client } = build();
      const created = await client.createSession({ ...session, description: "Table 4" });
      expect(yagoutpay.requests[1]?.body).toEqual({
        requestId: "FLM-1",
        amount: 1100.5,
        successUrl: session.successUrl,
        failUrl: session.failUrl,
        cancelUrl: session.cancelUrl,
        customerPhone: "251911234567",
        description: "Table 4",
      });
      expect(created).toMatchObject({
        sessionId: "cs_fake_1",
        requestId: "FLM-1",
        amountSantim: 110_050,
        currency: "ETB",
        status: "open",
        secondsRemaining: 600,
      });
    });

    it("gives back the same open session for the same requestId", async () => {
      const { client } = build();
      const first = await client.createSession(session);
      const second = await client.createSession(session);
      expect(second.sessionId).toBe(first.sessionId);
    });

    it("pays a session directly, with the method and the phone", async () => {
      const { yagoutpay, client } = build();
      const created = await client.createSession(session);
      expect(
        await client.pay(created.sessionId, {
          paymentMethod: "CBE-MB",
          customerPhone: "251911234567",
        }),
      ).toMatchObject({
        status: "pending",
        paymentCode: "4400123456",
        formUrl: null,
      });
      expect(yagoutpay.requests.at(-1)).toMatchObject({
        method: "POST",
        path: "/checkout/sessions/cs_fake_1/pay",
        body: { paymentMethod: "CBE-MB", customerPhone: "251911234567" },
      });
    });

    it("reads a session by request id, encoding it in the path", async () => {
      const { yagoutpay, client } = build();
      await client.createSession({ ...session, requestId: "FLM 1/2" });
      yagoutpay.setStatus("FLM 1/2", "COMPLETED");
      expect(await client.getSessionByRequestId("FLM 1/2")).toMatchObject({
        status: "completed",
        amountSantim: 110_050,
        paidAt: "2026-12-26T18:00:07+00:00",
      });
      expect(yagoutpay.requests.at(-1)?.path).toBe("/checkout/sessions/by-request/FLM%201%2F2");
    });
  });

  describe("errors", () => {
    it("carries YagoutPay's error code and message", async () => {
      const { client } = build();
      expect(
        await errorOf(client.createSession({ ...session, customerPhone: "12" })),
      ).toMatchObject({
        statusCode: 400,
        code: "invalid_mobile",
        message: "Invalid mobile",
      });
      expect(await errorOf(client.getSessionByRequestId("nope"))).toMatchObject({
        statusCode: 404,
        code: "not_found",
      });
    });

    it("reads Retry-After on a 429", async () => {
      const { yagoutpay, client } = build();
      await client.accessToken();
      yagoutpay.nextAnswer = {
        status: 429,
        body: {
          success: false,
          error: "rate_limited",
          message: "Too many attempts. Try again later.",
        },
        headers: { "Retry-After": "30" },
      };
      expect(await errorOf(client.getSessionByRequestId("FLM-1"))).toMatchObject({
        statusCode: 429,
        code: "rate_limited",
        retryAfterSeconds: 30,
      });
    });

    it("treats success: false as an error even with HTTP 200", async () => {
      const { yagoutpay, client } = build();
      await client.accessToken();
      yagoutpay.nextAnswer = {
        status: 200,
        body: { success: false, error: "terminal", message: "Done" },
      };
      expect(
        await errorOf(
          client.pay("cs_x", { paymentMethod: "TELEBIRR", customerPhone: "251911234567" }),
        ),
      ).toMatchObject({
        statusCode: 200,
        code: "terminal",
      });
    });

    it("reports a network failure and a timeout as status 0", async () => {
      const { yagoutpay, client } = build();
      yagoutpay.outage();
      expect(await errorOf(client.accessToken())).toBeInstanceOf(YagoutPayApiError);
      expect(await errorOf(client.accessToken())).toMatchObject({ statusCode: 0 });
      const slow = build({ timeoutMs: 20 });
      server.use(
        http.all(`${FAKE_YAGOUTPAY_BASE_URL}/*`, async () => {
          await delay(200);
          return HttpResponse.json({});
        }),
      );
      expect(await errorOf(slow.client.accessToken())).toMatchObject({ statusCode: 0 });
    });

    it("reports a session it cannot read as status 200", async () => {
      const { yagoutpay, client } = build();
      await client.accessToken();
      yagoutpay.nextAnswer = { status: 200, body: { success: true, data: { status: "open" } } };
      expect(await errorOf(client.getSessionByRequestId("FLM-1"))).toMatchObject({
        statusCode: 200,
      });
    });
  });
});
