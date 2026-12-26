# @waldo/chapa

A Chapa API v2 client and its adapter onto the `@waldo/payments` port. Ported from maya-flix
`@etm/chapa` and its NestJS `chapa.adapter.ts`, without NestJS, hosted checkout and refunds
(DEC-0042). Designed in EPIC-04/D11; the provider is chosen per method (DEC-0041).

It imports only `@waldo/payments` and holds no app values (DEC-0023): the app passes the secret
key, the webhook secret, the base URL and the timeouts. Only an app's composition root builds it.
Server only.

## Use

```ts
import { CHAPA_BASE_URL, ChapaPaymentProvider, createChapaClient } from "@waldo/chapa";

const chapa = new ChapaPaymentProvider({
  client: createChapaClient({
    secretKey: env.CHAPA_SECRET_KEY,
    baseUrl: CHAPA_BASE_URL,
    timeoutMs: 15_000,
  }),
  webhookSecret: env.CHAPA_WEBHOOK_SECRET,
  chargeTimeoutSeconds: 90,
});
```

## The client

| Call                                              | Chapa endpoint                     | Notes                                                                                         |
| ------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------- |
| `directCharge(input)`                             | `POST /payments/direct`            | Santim, `ETB`, our reference (at most 20 characters), the phone as `2519…`, `Idempotency-Key` |
| `validateDirectCharge(input)`                     | `POST /payments/direct/validate`   | The one-time code of an OTP wallet; Chapa's word only                                         |
| `verifyPayment(reference)`                        | `GET /payments/{reference}/verify` | By Chapa's reference or ours                                                                  |
| `listPaymentMethods()`                            | `GET /payments/methods`            | Unreadable entries are left out                                                               |
| `verifyWebhookSignature(rawBody, header, secret)` |                                    | `x-chapa-signature`, the hex HMAC-SHA256 of the raw body                                      |

A failed call throws `ChapaApiError` with `statusCode` (0 when Chapa was not reached or timed out),
Chapa's error `code` and the body.

## The adapter

`ChapaPaymentProvider` implements `PaymentProvider` and passes `describePaymentProviderContract`.

- **Charge:** a direct charge. Chapa answers with a USSD prompt (`ussd_push`; it ends when Chapa
  says, at most `chargeTimeoutSeconds`) or, for some wallets, a six-digit code (`otp`). The phone
  must be Ethiopian.
- **Verify:** by Chapa's reference, then ours. A success must be whole santim in ETB. The amount
  and Chapa's `service_fee` are reported apart, so settlement accepts either the amount or the
  amount less the fee. A payment refunded since, at Chapa's dashboard, still counts as taken.
- **Failure reasons:** Chapa sends no reason code, so the reason is read from its status and words:
  `cancelled` is `declined`, `expired` is `timed_out`, and words about balance, PIN, time-out or
  rejection map to `insufficient_balance`, `wrong_pin`, `timed_out` or `declined`. Anything else
  is `other`.
- **Webhooks:** `x-chapa-signature` is checked against the raw body. Refund and payout notices
  answer `null`. Chapa sends no event id, so the app de-duplicates by a hash of the body.
- **Errors:** a network error, a timeout, a 5xx, a 401 or 403 (our key), a 408, 425 or a 404 that
  is not Chapa's own is `ProviderUnavailableError`; a 429 is `ProviderBusyError`. Chapa's
  not-found is `PaymentNotFoundError`. Any other refusal is `PaymentRejectedError('declined')`.
- **Capabilities:** `otp` and `methods` are supported (the methods Chapa can charge directly in
  ETB). `closeCheckout` is not: Chapa has no cancel endpoint, so a charge the app ended can be
  paid until Chapa's prompt runs out (`checkoutOpenMinutes`, 5). There is no refund (DEC-0042).

## Tests

`pnpm --filter @waldo/chapa test`. They fake Chapa at the HTTP layer with msw
(`src/__tests__/fake-chapa.ts`), refuse any request without a handler, and use no real keys.
