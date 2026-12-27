# @waldo/yagoutpay

A YagoutPay checkout API client and its adapter onto the `@waldo/payments` port. Written from
YagoutPay's public API docs. It does not use YagoutPay's hosted page: the app opens a checkout
session and pays it directly. Refunds are out (DEC-0042). Designed in EPIC-04/D11; the provider is
chosen per method (DEC-0041).

It imports only `@waldo/payments` and holds no app values (DEC-0023). The app passes:

- the client id and secret
- the webhook secret
- the base URL
- the return URLs
- the timeouts

Only an app's composition root builds it. Server only.

## Use

```ts
import {
  createYagoutPayClient,
  YAGOUTPAY_SANDBOX_BASE_URL,
  YagoutPayPaymentProvider,
} from "@waldo/yagoutpay";

const yagoutpay = new YagoutPayPaymentProvider({
  client: createYagoutPayClient({
    clientId: env.YAGOUTPAY_CLIENT_ID,
    clientSecret: env.YAGOUTPAY_CLIENT_SECRET,
    baseUrl: YAGOUTPAY_SANDBOX_BASE_URL, // or YAGOUTPAY_LIVE_BASE_URL
    timeoutMs: 15_000,
  }),
  webhookSecret: env.YAGOUTPAY_WEBHOOK_SECRET,
  chargeTimeoutSeconds: 90,
  returnUrls: { successUrl, failUrl, cancelUrl },
});
```

## The client

| Call                            | YagoutPay endpoint                              | Notes                                                                                     |
| ------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `accessToken()`                 | `POST /auth/token`                              | Cached; renewed `tokenRenewSeconds` (default 60) before `expires_in` runs out             |
| `createSession(input)`          | `POST /checkout/sessions`                       | Our reference as `requestId` (at most 128 characters), the amount in ETB, the return URLs |
| `pay(sessionId, input)`         | `POST /checkout/sessions/{sessionId}/pay`       | The method and the phone as `2519…`                                                       |
| `getSessionByRequestId(id)`     | `GET /checkout/sessions/by-request/{requestId}` | The amount back in santim; the status lowercased                                          |
| `verifyYagoutPaySignature(...)` |                                                 | `X-YagoutPay-Signature: t=…,v1=…`, the hex HMAC-SHA256 of `"{t}.{rawBody}"`, ±300 s       |

Token handling:

- Callers that ask for a token at the same time share one request.
- A 401 other than `invalid_credentials` drops the token and retries the call once.

Amounts:

- Santim become ETB with two decimals, so 110 050 santim is sent as `1100.5`.
- An amount read back must be whole santim, or the call is refused.

A failed call throws `YagoutPayApiError`. It carries:

- `statusCode`: 0 when YagoutPay was not reached or timed out
- YagoutPay's error `code`
- `retryAfterSeconds` from a 429
- the body

## The adapter

`YagoutPayPaymentProvider` implements `PaymentProvider` and passes `describePaymentProviderContract`.

- **Charge:**
  - Opens a session, then pays it with the method code.
  - Answers by method:
    - `CBE-MB` answers with its payment code (`payment_code`).
    - `MASTERCARD` answers with its card form (`redirect`).
    - `TELEBIRR`, `DASHEN-SUPERAPP` and the rest answer with a USSD prompt (`ussd_push`). The prompt ends with the session, at most `chargeTimeoutSeconds`.
  - Refuses before calling YagoutPay:
    - an amount under 1 ETB
    - a reference over 128 characters
    - a phone that is not Ethiopian
  - A retry while the first pay is still starting (`payment_in_progress`) counts as started.
- **Verify:**
  - Looks the session up by our reference.
  - Only `completed` is a success.
  - `failed` and `expired` are failures; `cancelled` is cancelled. Anything else is pending.
  - The amount comes back as charged, so settlement refuses a session that charged another amount.
- **Failure reasons:**
  - YagoutPay sends no reason code, so the reason is read from its words.
  - Words about balance, PIN, time-out or rejection give `insufficient_balance`, `wrong_pin`, `timed_out` or `declined`.
  - `expired` gives `timed_out`. Anything else gives `other`.
- **Webhooks:**
  - `X-YagoutPay-Signature` is checked against the raw body and the clock. A delivery more than 300 s old is refused.
  - Only `payment.*` and `checkout.*` events are read. Refund, dispute and B2C events answer `null`.
  - The event id is the body's `id`, or else `X-YagoutPay-Delivery`.
- **Errors:**
  - `ProviderUnavailableError`:
    - a network error or a timeout
    - a 5xx
    - a 401 or 403 (our credentials, our IP, or direct pay not enabled for the account)
    - a 404 that is not YagoutPay's own
  - `ProviderBusyError`: a 429.
  - `PaymentNotFoundError`: YagoutPay's `not_found`.
  - `PaymentRejectedError`:
    - `unsupported_method`: an unknown method
    - `invalid_input`: a bad phone or body
    - `declined`: a finished or expired session, and any other refusal
- **Capabilities:**
  - `otp`, `closeCheckout` and `methods` are all unsupported.
    - Direct pay asks for no one-time code.
    - There is no cancel endpoint, so a session the app ended can be paid until YagoutPay expires it (`checkoutOpenMinutes`, 10).
    - Methods are listed only on a session.
  - There is no refund (DEC-0042).

## Tests

`pnpm --filter @waldo/yagoutpay test`:

- YagoutPay is faked at the HTTP layer with msw (`src/__tests__/fake-yagoutpay.ts`).
- Any request without a handler is refused.
- No real keys are used.
