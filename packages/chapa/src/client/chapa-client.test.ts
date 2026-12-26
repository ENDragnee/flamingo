import { delay, http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import {
  FAKE_CHAPA_BASE_URL,
  FAKE_CHAPA_OTP,
  FAKE_CHAPA_OTP_METHOD,
  FAKE_CHAPA_SECRET_KEY,
  FakeChapa,
} from "../__tests__/fake-chapa";
import { useMswServer } from "../__tests__/server";
import { ChapaApiError, createChapaClient } from "./chapa-client";

const server = useMswServer();

function build(timeoutMs = 5_000) {
  const chapa = new FakeChapa();
  server.use(...chapa.handlers);
  const client = createChapaClient({
    secretKey: FAKE_CHAPA_SECRET_KEY,
    baseUrl: FAKE_CHAPA_BASE_URL,
    timeoutMs,
  });
  return { chapa, client };
}

const charge = {
  paymentMethod: "telebirr",
  amount: 110_000,
  currency: "ETB" as const,
  merchantReference: "FLM-1",
  idempotencyKey: "direct-FLM-1",
  phoneNumber: "251911234567",
  callbackUrl: "https://app.example.test/api/webhooks/payments/chapa",
  metadata: { merchantReference: "FLM-1" },
};

const errorOf = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => error,
  );

describe("ChapaClient", () => {
  it("refuses a config without a key, URL or timeout", () => {
    expect(() =>
      createChapaClient({ secretKey: "", baseUrl: FAKE_CHAPA_BASE_URL, timeoutMs: 1 }),
    ).toThrow();
    expect(() => createChapaClient({ secretKey: "k", baseUrl: "nope", timeoutMs: 1 })).toThrow();
  });

  describe("directCharge", () => {
    it("posts the charge in santim with the key and the idempotency key", async () => {
      const { chapa, client } = build();
      const result = await client.directCharge(charge);
      expect(result).toMatchObject({
        authType: "ussd",
        rawAuthType: "USSD",
        chapaReference: "CHFAKE1",
        paymentStatus: "PENDING",
        createdAt: "2026-12-01T10:00:00Z",
        expiresAt: "2026-12-01T10:05:00Z",
      });
      const [request] = chapa.requests;
      expect(request?.method).toBe("POST");
      expect(request?.path).toBe("/payments/direct");
      expect(request?.headers.get("authorization")).toBe(`Bearer ${FAKE_CHAPA_SECRET_KEY}`);
      expect(request?.headers.get("idempotency-key")).toBe("direct-FLM-1");
      expect(request?.body).toEqual({
        payment_method: "telebirr",
        amount: 110_000,
        currency: "ETB",
        merchant_reference: "FLM-1",
        customer: { phone_number: "251911234567" },
        callback_url: "https://app.example.test/api/webhooks/payments/chapa",
        metadata: { merchantReference: "FLM-1" },
      });
    });

    it("reads an OTP answer", async () => {
      const { client } = build();
      const result = await client.directCharge({ ...charge, paymentMethod: FAKE_CHAPA_OTP_METHOD });
      expect(result.authType).toBe("otp");
    });

    it("refuses before calling Chapa: under 100 santim, fractions, a long reference, a + phone", async () => {
      const { chapa, client } = build();
      for (const bad of [
        { amount: 99 },
        { amount: 1_000.5 },
        { merchantReference: "x".repeat(21) },
        { phoneNumber: "+251911234567" },
      ]) {
        await expect(client.directCharge({ ...charge, ...bad })).rejects.toThrow();
      }
      expect(chapa.requests).toEqual([]);
    });
  });

  describe("validateDirectCharge", () => {
    it("posts the code and reads the payment", async () => {
      const { chapa, client } = build();
      const started = await client.directCharge({
        ...charge,
        paymentMethod: FAKE_CHAPA_OTP_METHOD,
      });
      const result = await client.validateDirectCharge({
        reference: started.chapaReference,
        paymentMethod: FAKE_CHAPA_OTP_METHOD,
        otp: FAKE_CHAPA_OTP,
      });
      expect(result).toMatchObject({
        status: "success",
        amount: 110_000,
        merchantReference: "FLM-1",
      });
      expect(chapa.requests.at(-1)?.body).toEqual({
        reference: "CHFAKE1",
        payment_method: FAKE_CHAPA_OTP_METHOD,
        otp: FAKE_CHAPA_OTP,
      });
    });

    it("gives Chapa's error for a wrong code", async () => {
      const { client } = build();
      const started = await client.directCharge({
        ...charge,
        paymentMethod: FAKE_CHAPA_OTP_METHOD,
      });
      const error = await errorOf(
        client.validateDirectCharge({
          reference: started.chapaReference,
          paymentMethod: FAKE_CHAPA_OTP_METHOD,
          otp: "000000",
        }),
      );
      expect(error).toBeInstanceOf(ChapaApiError);
      expect(error).toMatchObject({
        statusCode: 400,
        code: "INVALID_VALUE",
        message: "Invalid OTP",
      });
    });
  });

  describe("verifyPayment", () => {
    it("reads amount, fee, status and references, by either reference", async () => {
      const { chapa, client } = build();
      await client.directCharge(charge);
      chapa.setStatus("FLM-1", "success");
      for (const reference of ["FLM-1", "CHFAKE1"]) {
        expect(await client.verifyPayment(reference)).toMatchObject({
          chapaReference: "CHFAKE1",
          merchantReference: "FLM-1",
          amount: 110_000,
          serviceFee: 300,
          currency: "ETB",
          status: "success",
          paymentMethod: "telebirr",
          updatedAt: "2026-12-01T10:05:00Z",
        });
      }
    });

    it("encodes the reference in the path", async () => {
      const { chapa, client } = build();
      await errorOf(client.verifyPayment("a/b c"));
      expect(chapa.requests.at(-1)?.path).toBe("/payments/a%2Fb%20c/verify");
    });

    it("gives Chapa's not-found error", async () => {
      const { client } = build();
      expect(await errorOf(client.verifyPayment("unknown"))).toMatchObject({
        statusCode: 404,
        code: "NOT_FOUND",
      });
    });
  });

  it("lists the payment methods, leaving out unreadable entries", async () => {
    const { chapa, client } = build();
    const methods = await client.listPaymentMethods();
    expect(methods.map((m) => m.slug)).toEqual([
      "telebirr",
      "card",
      "paused",
      "dollar",
      "closed",
      FAKE_CHAPA_OTP_METHOD,
    ]);
    expect(methods[0]).toEqual({
      slug: "telebirr",
      name: "Telebirr",
      isMobileMoney: true,
      canProcessPayments: true,
      canProcessDirectCharge: true,
      currencies: ["ETB"],
    });
    chapa.nextAnswer = {
      status: 200,
      body: { status: "success", data: [{ name: "" }, { slug: "x", name: "X" }] },
    };
    expect((await client.listPaymentMethods()).map((m) => m.slug)).toEqual(["x"]);
  });

  describe("errors", () => {
    it("treats an HTTP 200 with status failed as an error", async () => {
      const { chapa, client } = build();
      chapa.nextAnswer = { status: 200, body: { status: "failed", message: "Charge refused" } };
      expect(await errorOf(client.directCharge(charge))).toMatchObject({
        statusCode: 200,
        message: "Charge refused",
      });
    });

    it("reports a server error with its status and a body that is not JSON", async () => {
      const { client } = build();
      server.use(
        http.all(
          `${FAKE_CHAPA_BASE_URL}/*`,
          () => new HttpResponse("Bad gateway", { status: 502 }),
        ),
      );
      expect(await errorOf(client.verifyPayment("FLM-1"))).toMatchObject({
        statusCode: 502,
        responseBody: "Bad gateway",
        message: "Chapa API responded with HTTP 502",
      });
    });

    it("reports a network failure and a timeout as status 0", async () => {
      const { chapa, client } = build();
      chapa.outage();
      expect(await errorOf(client.verifyPayment("FLM-1"))).toMatchObject({ statusCode: 0 });
      const slow = build(20);
      server.use(
        http.all(`${FAKE_CHAPA_BASE_URL}/*`, async () => {
          await delay(200);
          return HttpResponse.json({ status: "success", data: [] });
        }),
      );
      expect(await errorOf(slow.client.listPaymentMethods())).toMatchObject({ statusCode: 0 });
    });

    it("reports an answer it cannot read as status 200", async () => {
      const { chapa, client } = build();
      chapa.nextAnswer = { status: 200, body: { status: "success", data: { auth_type: "USSD" } } };
      expect(await errorOf(client.directCharge(charge))).toMatchObject({ statusCode: 200 });
    });
  });
});
