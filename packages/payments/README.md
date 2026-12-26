# @waldo/payments

The provider-neutral payment port, its settlement rules, the contract tests every adapter passes,
and the `simulated` provider. Ported from maya-flix `@etm/payments` without its video specifics
(checkout items, VAT lines), refunds and disputes (DEC-0042). Designed in EPIC-04/D11.

It imports no other workspace package and reads no environment variable: an app passes every value
(the clock, secrets, timeouts). Adapters for real providers live in their own packages
(`@waldo/chapa`, `@waldo/yagoutpay`) and import only this one. Server only.

## The port

One kind of payment: a push charge to the payer's wallet or bank app, started by staff with the
payer's phone number. A charge counts as paid only once the server has asked the provider itself.

```ts
interface PaymentProvider {
  id: PaymentProviderId; // a lowercase slug, e.g. "chapa"
  displayName: string;
  actionKinds: readonly ChargeActionKind[]; // what createCharge may answer
  chargeTimeoutSeconds: number; // when the app gives up on a charge
  checkoutOpenMinutes: number; // how long the provider may still take the money
  createCharge(input: ChargeInput): Promise<ChargeAction>;
  verify(ref: PaymentRef): Promise<PaymentResult>;
  parseWebhook(raw: RawWebhook): PaymentEvent | null; // throws InvalidSignatureError
  otp: Capability<OtpAuthorizationPort>;
  closeCheckout: Capability<CheckoutClosePort>;
  methods: Capability<PaymentMethodsPort>;
}
```

| Type                   | What it holds                                                                                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ChargeInput`          | `reference` (ours, echoed back), `amountMinor` (positive safe integer), `currency` (`ETB`), `method` (the provider's wallet code), `phone` (`+251…`), `expiresAt`, `callbackUrl`, `metadata` |
| `ChargeAction`         | `ussd_push` (with `expiresAt`), `otp` (with `otpLength`), `payment_code` (with `code`), `redirect` (with `url`); each with `providerReference`                                               |
| `PaymentRef`           | `reference` and the provider's `providerReference` (or `null`)                                                                                                                               |
| `PaymentResult`        | `succeeded` (`amountMinor`, `feeMinor`, `settledAt`), `pending`, or `failed` / `cancelled` with a `PaymentFailureReason` and the provider's `message`                                        |
| `PaymentFailureReason` | `declined`, `wrong_pin`, `insufficient_balance`, `timed_out`, `unavailable`, `other`                                                                                                         |
| `PaymentEvent`         | which charge a webhook is about, its event id and the status it claims. No amount: verify first                                                                                              |
| `Capability<P>`        | `{ supported: true, port }` or `{ supported: false, reason }`; the compiler forces the second branch                                                                                         |

Errors are typed, so callers branch on `code`, never on vendor messages:

| Error                      | `code`                 | Meaning                                                                                                     |
| -------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| `ProviderUnavailableError` | `provider_unavailable` | Not reached, timed out, or a server error. Retryable. A charge may or may not exist: verify first           |
| `ProviderBusyError`        | `provider_unavailable` | Rate limited; the provider certainly did nothing                                                            |
| `InvalidSignatureError`    | `invalid_signature`    | A webhook unsigned, wrongly signed, altered or stale                                                        |
| `PaymentNotFoundError`     | `not_found`            | The provider does not know the reference                                                                    |
| `PaymentRejectedError`     | `rejected`             | Refused, with `reason`: `invalid_amount`, `invalid_input`, `invalid_code`, `unsupported_method`, `declined` |

`assertChargeInput(providerId, input)` refuses what no provider may be asked to charge; every
adapter calls it first. `createPaymentRegistry([{ provider, enabled }])` keys the providers an app
built: `get(id)` for a charge's stored provider, `requireEnabled(id)` for a new charge.

## Settlement

Pure rules that every path (webhook, polling, sweep) applies the same way:

- `paysExactly(charged, reported, fee)`: the reported amount is the charge, or the charge plus the
  provider's fee. Integer minor units, no ×100 tolerance.
- `decideSettlement(charge, verified)`: `settle` only for a verified success for this provider and
  reference, in its currency, for exactly its amount; a success settles a charge the app had ended
  too (a late success), never a settled one twice. A failure is recorded only on an open charge.
  Otherwise `wait`, or `refuse` with the reason.
- `applySettlement(store, charge, verified)` runs the decision against a `SettlementStore`.
- `timedOutResult(charge)`: the result to record when an open charge ran out of time.

## The simulated provider

No network; every status follows from the injected clock. A charge waits for the payer, then ends
as the phone number's last digit says, reproducing the v2 prototype:

| Last digit | Outcome after `answerAfterSeconds`                                    |
| ---------- | --------------------------------------------------------------------- |
| 1          | `failed`, `wrong_pin`                                                 |
| 2          | `failed`, `insufficient_balance`                                      |
| 3          | `cancelled`, `declined` (the payer cancels)                           |
| 4          | no answer: `failed`, `timed_out` once `promptSeconds` are over        |
| 5          | the gateway is down: `createCharge` throws `ProviderUnavailableError` |
| any other  | `succeeded`                                                           |

```ts
import { createSimulatedProvider } from "@waldo/payments";

const { provider } = createSimulatedProvider({
  clock: () => new Date(),
  promptSeconds: 90,
  answerAfterSeconds: 4,
  methods: [
    { code: "telebirr", displayName: "Telebirr", type: "mobile_money", action: "ussd_push" },
  ],
  webhookSecret: process.env.SIMULATED_WEBHOOK_SECRET!,
});
```

A method's `action` may also be `otp` (the code is `otpCode`, default `123456`) or `payment_code`.
It supports `closeCheckout` and `methods`. Its webhooks carry `x-simulated-signature`, the hex
HMAC-SHA256 of the raw body; `control.signedWebhook(ref)` makes one.

## Testing (`@waldo/payments/testing`)

- `describePaymentProviderContract(name, setup)`: the contract every adapter passes, against its
  provider faked at the HTTP layer. `setup` gives the provider, a method, hooks to complete a
  charge and sign a webhook, the otp hooks when supported, and an outage switch.
- `createFakePaymentProvider(options)`: an in-memory provider driven by its control, the reference
  for an adapter. Tests only.
- `describeSettlementScenarios(entryPoint, harness)` and `createInMemorySettlementStore()`: the
  settlement scenarios each entry point of an app runs, so they cannot disagree.

Run the tests with `pnpm --filter @waldo/payments test`.
