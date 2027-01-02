# Tasks

## 1. FEATURE-0401 · Schema, permissions and contracts

- [x] 1.1 [backend] Check that `Adjustment`, `BillPart`, `BillPartLine`, `Payment`, `GatewayCharge`, `GatewayEvent`, `DayMethodTotal`, `VenueSettings` and `BusinessDay` in `packages/db` match ARCH-009 §3 and design.md, and that `init` has `payment_one_target`, `payment_reference_rules`, `gateway_charge_one_pending_part` and `business_day_note_on_difference`; verify with DB tests that a second pending charge on a part and a card payment without a reference both fail
- [x] 1.2 [backend] Add the migration `bill_payment` from design.md D13; verify with DB tests that each new constraint and trigger refuses a bad row and accepts a good one
- [x] 1.3 [backend] Add the permissions from design.md D1 with their grants in `SYSTEM_ROLES` and the migration `bill_payment_permissions`; verify with a unit test that a waiter takes payment only through `billing.payment.take`, the cashier holds `billing.payment.take-any` and `settings.day.close`, and only admin approves, voids, reviews and manages the payment settings
- [x] 1.4 [backend] Add the `billing.ts` and `charges.ts` contracts, the day close in `day.ts`, the `charge.changed` signal and the audit vocabulary of design.md D13 and D14, and regenerate the client; verify the contract tests and `pnpm api:contract:check` pass

## 2. FEATURE-0402 · Payments on a bill (bill-payment, payment-gateway)

Depends on: FEATURE-0401.

- [x] 2.1 [backend] Add the `billing` module with `paymentLock` and `billTotals` from design.md D2 and D5, and the bill's payment view; verify the "One ticket still preparing" scenario and that a draft, pending or rejected round locks payment
- [x] 2.2 [backend] Add `recordPayment` for cash (`counter`) and card (`pos` with the approval reference) with the row rule from design.md D1; verify the "Cashier closes a waiter's bill", "Pay by Telebirr" (shape of a payment) and "Card without approval code" scenarios, and that another waiter is refused
- [x] 2.3 [backend] Add the manual fallback with reference and reason, audited as `payment.manual` (design.md D10); verify the "Provider down" scenario's payment half and that a manual payment without a reason is refused
- [x] 2.4 [backend] Add tips (design.md D4); verify the "Card payment with tip" scenario: the payment is 1,100 ETB, the tip 100 ETB credited to the owner, and the tip is not in the bill's paid total
- [x] 2.5 [backend] Close the bill when its last part is paid, freeing the table, and freeze the bill against new rounds once money is fixed (design.md D2, `bill_paying` in the service module); verify the "Last part paid" scenario on the table board and that adding a round to a part-paid bill is refused
- [x] 2.6 [backend] Put payments on the open business day (design.md D4); verify the "Payment after midnight" scenario with a fixed clock
- [x] 2.7 [backend] Add the routes, signals and `Idempotency-Key` of design.md D14 for this feature; verify a repeated payment with the same key returns the first answer and records one payment
- [x] 2.8 [frontend] Add the payment sheet (lock message, totals, cash, card with reference, manual, tip) on `/floor/bills/[id]` and `/cashier`; verify the "One ticket still preparing" and "Card payment with tip" scenarios with Playwright at phone width
- [x] 2.9 [backend] Add `GET /paid-bills` (design.md D1, 2027-01-02 amendment): every day's paid bills, paged and searchable; verify the "Look up a payment" scenario from the list to the reference, that only the cashier and admin may read it, the search, and that paging gives each bill once

## 3. FEATURE-0403 · Split bills (bill-payment)

Depends on: FEATURE-0402.

- [x] 3.1 [backend] Add the even split from design.md D3 (2 to 20 parts, leftover santim to part 1); verify the "Three ways" scenario and that 1 and 21 parts are refused
- [x] 3.2 [backend] Add the by-item split with every unit in exactly one part; verify the "Item left unassigned" scenario and that the parts add up to the bill total with an item and a bill discount
- [x] 3.3 [backend] Replace a split while no part is paid and no charge is pending, keeping old parts as `replaced`; verify the "Two of three parts paid" scenario and that a split after a paid part is refused
- [x] 3.4 [frontend] Add the split step to the payment sheet (evenly, by item); verify the "Three ways" and "Item left unassigned" scenarios with Playwright

## 4. FEATURE-0404 · Discounts, comps and the approval limit (bill-payment)

Depends on: FEATURE-0403.

- [x] 4.1 [backend] Add bill and item discounts (percent and amount) with a reason and the clamping from design.md D5; verify the "Discount without reason" scenario and that a discount larger than the bill makes it 0, not negative
- [x] 4.2 [backend] Add comps on a line; verify the "Comp a dessert" scenario
- [x] 4.3 [backend] Add the approval limit with `pending_approval`, the admin notification, approve and decline, and remove (design.md D5); verify the "Over the limit" scenario, that two discounts under the limit whose sum is over it wait, and that two admins deciding at once give one decision
- [x] 4.4 [backend] Audit every adjustment change; verify the entries for a request, an approval and a removal
- [x] 4.5 [frontend] Add discounts and comps to the payment sheet and the admin approval from the notification; verify the "Over the limit" scenario with Playwright

## 5. FEATURE-0405 · Void a bill (bill-payment)

Depends on: FEATURE-0402.

- [x] 5.1 [backend] Add void as in design.md D6 (admin, reason, no payments, no pending charge; draft deleted, pending round rejected, tickets cancelled); verify the "Void after a partial payment" scenario, that the table is free after a void, and the `bill.voided` audit entry
- [x] 5.2 [frontend] Add void on the bill for admin; verify a void with a reason frees the table on the board

## 6. FEATURE-0406 · Day close (day-close)

Depends on: FEATURE-0402.

- [x] 6.1 [backend] Add the day-close preview with open bills and tabs, totals by method and expected cash (design.md D7, ARCH-009 §6); verify the "Tab still open" scenario and the "Start of day" scenario's expected cash
- [x] 6.2 [backend] Add `settings.closeDay` with the cash count, the note rule and `DayMethodTotal`; verify the "Drawer short" and "Close with a difference and no note" scenarios and that two closes at once give one
- [x] 6.3 [backend] Add the closed-day record, read-only; verify the "View a closed day" scenario, that a closed day cannot be changed, and that the next day opens with a new float
- [x] 6.4 [frontend] Add day close on `/cashier` and the closed-day view; verify the "Drawer short" scenario with Playwright at tablet width
- [x] 6.5 [backend] Add `GET /days` (design.md D7, 2027-01-02 amendment): the closed days, newest first, paged; verify that only holders of `settings.day.close` may read it, that the open day is not in it, and that paging gives each day once

## 7. FEATURE-0407 · `@waldo/payments`: port, settlement and the simulated provider

Depends on: FEATURE-0401.

- [x] 7.1 [backend] Create `@waldo/payments` with the port and errors from design.md D11, ported from maya-flix without its video specifics, refunds and disputes; add it to `docs/mappings/packages.md` and the layer rules; verify `pnpm lint:depcruise` refuses an import of another workspace package
- [x] 7.2 [backend] Port the settlement rules; verify that only an exact amount (or amount plus the provider's fee) for the right reference settles
- [x] 7.3 [backend] Port the contract tests (`describePaymentProviderContract`), the fake provider and the settlement scenarios; verify the fake provider passes them
- [x] 7.4 [backend] Add the `simulated` provider with the v2 prototype flows (90 s prompt, wrong PIN, low balance, guest cancels, timeout, gateway down) on an injected clock; verify it passes the contract tests and gives each failure

## 8. FEATURE-0408 · `@waldo/chapa`

Depends on: FEATURE-0407.

- [x] 8.1 [backend] Create `@waldo/chapa` with the client (direct charge with USSD or one-time code, validation, verify) ported from maya-flix; verify each call against the HTTP layer faked with msw
- [x] 8.2 [backend] Add the `x-chapa-signature` webhook check; verify a tampered body and a wrong secret are refused
- [x] 8.3 [backend] Add the adapter onto the port, ported from maya-flix's `chapa.adapter.ts` without NestJS; verify it passes the contract tests

## 9. FEATURE-0409 · `@waldo/yagoutpay`

Depends on: FEATURE-0407.

- [x] 9.1 [backend] Create `@waldo/yagoutpay` with the client from design.md D11 (token cached until it expires, checkout session, direct pay, status by request id, live and sandbox base URLs); verify each call against the HTTP layer faked with msw and that a second call reuses the token
- [x] 9.2 [backend] Add the `X-YagoutPay-Signature` check with the ±300 s window on an injected clock; verify a stale timestamp and a wrong secret are refused
- [x] 9.3 [backend] Add the adapter onto the port (`TELEBIRR`, `CBE-MB` with its payment code, `DASHEN-SUPERAPP`, `MASTERCARD`; `closeCheckout` unsupported); verify it passes the contract tests

## 10. FEATURE-0410 · Gateway charges in the app (payment-gateway)

Depends on: FEATURE-0402, FEATURE-0407.

- [x] 10.1 [backend] Add the provider switches and keys to `@waldo/env` and build the providers in `apps/web/src/server/payments.ts` (design.md D12); verify start-up refuses `CHAPA_ENABLED=true` without its keys
- [x] 10.2 [backend] Add the provider-per-method and discount-limit settings with `settings.payments.manage`; verify a provider that is switched off cannot be saved and the change is audited
- [x] 10.3 [backend] Add start, poll, code and cancel of a charge (design.md D8); verify the "Start a Telebirr charge", "Guest declines" and "Double tap" scenarios with the `simulated` provider
- [x] 10.4 [backend] Add `settleCharge` with `verify` before any payment; verify the "Guest shows a success screen" and "Look up a payment" scenarios and that settling one charge twice records one payment
- [x] 10.5 [backend] Add `/api/webhooks/payments/{provider}` storing a `GatewayEvent` before acting; verify a bad signature is refused and a replayed event changes nothing
- [x] 10.6 [backend] Add the `charges-sweep` cron job (design.md D8); verify a charge with no news is verified, one past `expiresAt` expires, and a late success is found
- [x] 10.7 [backend] Add late confirmation and the overpayment alert (design.md D9); verify the "Paid twice" scenario and that a late success on a part still due pays it
- [x] 10.8 [backend] Add the review list and mark reviewed (design.md D10); verify the "Provider down" scenario's review half and that a reviewed payment leaves the list
- [x] 10.9 [frontend] Add the waiting-for-guest sheet with cancel, failure reasons and retry, and the manual fallback offered when the provider is unavailable; verify the "Start a Telebirr charge" and "Guest declines" scenarios with Playwright and the `simulated` provider
- [x] 10.10 [frontend] Add `/admin/payments` (review list) and `/admin/payment-settings`, declaring them as the screens of `billing.payment.review` and `settings.payments.manage` with their navigation entries; verify the "Provider down" scenario's review half with Playwright

## 11. FEATURE-0411 · Card through direct pay (payment-gateway)

Depends on: FEATURE-0410.

YagoutPay's "POS" is a phone app on direct pay, so card is charged through direct pay's `MASTERCARD` card form on the staff phone (DEC-0043). The typed approval reference (FEATURE-0402) stays as the fallback.

- [x] 11.1 [backend] Let Card take a provider: a migration widening the CHECKs that limit provider settings, gateway charges and gateway payments to mobile money, and letting a card charge have no phone; YagoutPay's wallet code for Card is `MASTERCARD`, and only YagoutPay (and `simulated`) can be set for it; verify a card charge row with no phone is accepted and a Chapa setting for Card is refused
- [x] 11.2 [backend] Start a card charge (`POST /bill-parts/{id}/charges { method: "card" }`, no phone): a `redirect` answer becomes the charge's card form instead of a failure, kept on the charge so the sheet survives a reload, and the `simulated` provider gains a card method that answers with a form; verify the "Card payments" requirement with the reference returned automatically, and that a card charge settles only after `verify`, through polling, the webhook and the sweep
- [x] 11.3 [backend] Keep the typed approval reference as the fallback: with no provider for Card, or the provider unreachable, staff record card with the POS reference as today; a typed card entry while a provider is set for Card follows the manual fallback's review rules (D10); verify both paths
- [x] 11.4 [frontend] Open the card form on the staff phone from the payment sheet, wait for confirmation, and offer the typed reference when the provider is unavailable; verify a card payment with the `simulated` provider with Playwright

## 12. FEATURE-0412 · Seed data and finish

Depends on: FEATURE-0403, FEATURE-0404, FEATURE-0405, FEATURE-0406, FEATURE-0408, FEATURE-0409, FEATURE-0410.

- [x] 12.1 [backend] Extend `pnpm db:seed` with provider rows for `simulated` and some paid, split and discounted bills on the demo day; verify a second run changes nothing
- [x] 12.2 [shared] Correct ARCH-006 §5, §6 and §8 and ARCH-009 (§3.4, §4, §5, §6) for what this epic built, and update `STATUS.md`
- [ ] 12.3 [shared] Run `pnpm lint`, `pnpm lint:depcruise`, `pnpm test` and `pnpm test:e2e` all green, and confirm every scenario in this change's specs has a matching test

## Workflow follow-up

- Archive the change with `openspec archive add-bill-payment` after review, so its specs move into `openspec/specs/`.
- Update the epic 4 status in `openspec/roadmap.md`.
