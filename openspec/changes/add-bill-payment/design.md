# Design

## Context

- Epic 3 gives bills and tabs on an open business day (EPIC-03/D2), rounds that reach `served` (EPIC-03/D6), the table board, the notification service (EPIC-03/D7), idempotency keys (EPIC-03/D9, DEC-0038) and the signal outbox (DEC-0039). `settings.openDay` already takes the opening float in santim (EPIC-03/D2), which is this epic's "Opening float" requirement.
- The product rules are decided: every bill and tab closes before the day closes (DEC-0008); the day ends with a cash count against the opening float, and a difference needs a note (DEC-0009); mobile money goes through a provider's push charge, cards through a POS approval reference, and manual entries are flagged for review (DEC-0010). Q-01 is answered by DEC-0041 (Chapa and YagoutPay behind one port, chosen per method) and Q-03 by DEC-0042 (no provider refunds in v1). Q-02 is open: card stays a typed approval reference.
- The schema in `packages/db` (`billing.prisma`, `operations.prisma`) already holds `Adjustment`, `BillPart`, `BillPartLine`, `Payment`, `GatewayCharge`, `GatewayEvent`, `DayMethodTotal`, `VenueSettings.discountLimit` and the `BusinessDay` close columns, with `payment_one_target`, `payment_reference_rules`, `gateway_charge_one_pending_part`, `gateway_charge_one_pending_folio`, `business_day_note_on_difference` and `bill_void_reason` (ARCH-009 §3.4, §5). D13 lists what this epic adds.
- The charge flow is ARCH-006 §5; the state machines are ARCH-009 §4; revenue and expected cash are ARCH-009 §6. Money is integer santim (DEC-0021).
- The v2 prototype (`idea-board/v2/`) has the payment sheet and the push-charge flows the `simulated` provider reproduces. Screens follow the v4 prototype (DEC-0031).
- The provider code is ported from maya-flix (read only): `packages/payments` (port, settlement, contract tests), `packages/chapa`, and the NestJS adapter `apps/video/api/src/infrastructure/payments/chapa.adapter.ts`, whose logic is ported without NestJS.

## Goals / Non-Goals

**Goals:**
- The `billing` module in `@waldo/core` with every use case of the three specs, each checking its permission and row rules inside the use case (DEC-0017, DEC-0028).
- A gateway payment counts only after the server's own `verify`; the webhook, the polling and the sweep reach one idempotent settlement.
- Database rules for what must never be wrong: one payment per part, one pending charge per part, reference rules per entry, a closed day frozen, payments immutable but for their review.
- Three provider packages reusable outside Flamingo (DEC-0023), passing one set of contract tests.

**Non-Goals:**
- Refunds through a provider (DEC-0042).
- Card through direct pay (DEC-0043, answering Q-02): its own feature, FEATURE-0411.
- Charge to room and folio payments: `add-inn-stays` builds them on this epic's port, setting and rules.
- Reports over payments, tips and day closes: `add-reporting`.
- Paying out tips to staff (ARCH-009 §8).

## Decisions

### D1. The `billing` module and its permissions
- `packages/core/src/billing/` owns `Adjustment`, `BillPart`, `BillPartLine`, `Payment`, `GatewayCharge`, `GatewayEvent` and `PaymentMethodProvider`. `domain/` holds pure functions: `paymentLock(rounds, adjustments)`, `billTotals(lines, adjustments)`, `splitEvenly(total, n)`, `splitByItem(lines, adjustments, assignment)`, `needsApproval(amounts, limit)`, `chargeOutcome(charge, part, verified)`. The day close is `settings.closeDay`, next to `settings.openDay` (EPIC-03/D2), because `settings` owns `BusinessDay` (ARCH-003).
- Permissions in DEC-0028's `module.resource.action` form, granted to the system roles by the migration `bill_payment_permissions`; admin holds all of them through `*`:

| Permission | Roles | Allows |
| --- | --- | --- |
| `billing.payment.take` | waiter, bartender | Parts, payments and charges on a bill they own |
| `billing.payment.take-any` | cashier | The same on any bill |
| `billing.adjustment.apply` | waiter, bartender, cashier | Discounts and comps on a bill they may take payment on, up to the limit (D5) |
| `billing.adjustment.approve` | admin | Approve or decline an adjustment above the limit; admin's own apply at once |
| `billing.bill.void` | admin | Void an open bill with no payments (D6) |
| `billing.payment.review` | admin | The manual and overpayment review list (D10) |
| `settings.day.close` | cashier | Close the business day and read closed days (D7) |
| `settings.payments.manage` | admin | The discount limit and the provider of each method (D12) |

- Row rule for every part, payment, charge and adjustment: the actor is the bill's owner and holds `billing.payment.take`, or holds `billing.payment.take-any`. A use case checks the permission first, then the row rule; a failure is `forbidden` with `details.reason = "not_owner"`. Unlike rounds (EPIC-03/D1, second amendment), admin may take payment on any bill, as the cashier does, because it holds `take-any`.
- The payment taker is recorded in `Payment.takenById`; the bill's owner never changes (spec "Cashier closes a waiter's bill").

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0402 (PR #60):* Billing closes a bill through `service.closeBill` and checks the round freeze through `service.isPaying`, as modules call each other through `index.ts` (ARCH-003); service reads `BillPart` and `GatewayCharge` itself, so there is no import cycle.
- *2026-12-27, FEATURE-0406 (PR #67):* The day-close use cases are `settings`', but their routes are registered with the billing routes (`tags: ["billing"]`) and reached through `ApiDeps.billing` (`dayClosePreview`, `closeDay`, `getClosedDay`).
- *2027-01-02, the user's choice, FEATURE-0412's check (12.3), FEATURE-0402 (2.9):* `GET /paid-bills?q=&cursor=` (`billing.payment.take-any`, so the cashier and admin) lists every day's paid bills, last paid first, 50 a page, so a paid bill can be found again (spec "Look up a payment"). A row has the bill's number, table or tab, owner, when it was paid, the amount without tips and the methods; its references show when the bill is opened (`GET /bills/{id}/payment`). `q` is the exact bill number, or part of the table, the tab name or a payment's reference, an overpayment's too. Voided bills and folio payments are left out. The path is not under `/bills`, because `/bills/{id}` is registered first and would match it.

### D2. Payment unlocks when every round is served
- `paymentLock` answers `null` (unlocked) only for an open bill with at least one round, every round `served`, and no adjustment `pending_approval`. Otherwise it gives the reason: `nothing_served`, `not_served` ("Payment unlocks once every item is served"; a draft, pending, rejected or approved round counts), or `adjustment_pending` ("Waiting for admin approval").
- Every write of this module re-reads the bill under `SELECT … FOR UPDATE` on its row and checks the lock inside the transaction, so a round sent at the same moment cannot slip past it. A refusal is `conflict` with `details.reason` set to the lock reason.
- **Once money is fixed the bill is frozen.** When any part is paid or any charge is pending, the bill takes no new rounds: the service module's add-draft-line use case (EPIC-03/D4) refuses with `conflict`, `details.reason = "bill_paying"`. While no part is paid and no charge is pending, a new round is allowed and drops the parts (D3) back to none.

### D3. Parts: whole, even and by item
- A bill's parts are made the first time payment or a split is asked for. With no split, one `whole` part holds the total. The bill total is ARCH-009 §6's: Σ `unitPrice × quantity` of its lines, less applied item adjustments, less applied bill adjustments (D5).
- **Even:** 2 to 20 parts. Each gets `floor(total / n)` and the santim left over go to part 1, so 1,000 ETB in three is 333.34, 333.33 and 333.33 (spec "Three ways").
- **By item:** the request assigns each line's units to parts (`BillPartLine.quantity`). Every unit of every line must be in exactly one part, or the split is refused with `validation` listing the lines left out or over-assigned (spec "Item left unassigned"). A part's amount is its units' share of each line's net amount (a line's item adjustment shared out by units, santim left over to the lowest part holding that line), less its share of the bill adjustments in proportion to its net (santim left over to part 1). The parts always add up to the bill total exactly.
- **Replacing the set:** a split is allowed only while no part is paid and no charge is pending. The old parts are not deleted, because a charge that failed on one keeps a reference to it (`GatewayCharge` → `BillPart` is `Restrict`): they move to the new status `replaced`, and the new set takes indexes 1 to n. `bill_part_index_live` keeps `(billId, index)` unique among live parts (D13).
- **Amounts are fixed when parts are made.** `billTotals` computes each adjustment's amount from its kind and value on every read; making parts writes the computed amounts back to `Adjustment.amount`. Since parts are remade whenever the bill changes before money is taken (D2), the stored amounts of a paid bill are the ones it was paid at, and reports read them.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0402 (PR #60):* Adding a round to a bill whose parts are still due moves those parts to `replaced` instead of deleting them.
- *2026-12-27, FEATURE-0403 (PR #62):* In a by-item split the bill discount's leftover santim go to part 1, or to the next part with enough left when part 1's net would go below 0 (a part holding only comped lines). The same line named twice in one part is added up, not refused. A split refused because a part is paid answers `details.reason = "bill_paying"`, the same reason as the round freeze (D2).

### D4. Taking a payment: cash, card, manual; tips; closing frees the table
- A part is paid by one payment of exactly its `amountDue`, plus an optional tip: a guest who hands over more gets change, and a tip is entered as a tip (spec "Card payment with tip": 1,100 ETB amount, 100 ETB tip). `payment_one_per_part` makes a second payment on a part impossible, an overpayment aside (D9).
- `recordPayment(ctx, partId, input)` for the entries staff type in, in one transaction under the bill's row lock: a conditional update `due → paid` on the part (zero rows: `record_changed`), the `Payment` insert, and, when no due part is left, `open → paid` on the bill with `closedAt`.

| Method | Entry | Needs |
| --- | --- | --- |
| Cash | `counter` | nothing more |
| Card | `pos` | the POS approval reference (DEC-0010; spec "Card without approval code") |
| Telebirr, CBE Birr | `gateway` | a charge confirmed by the provider (D8); never typed in |
| Card, Telebirr, CBE Birr | `manual` | a reference and a reason (D10) |

- M-Pesa stays out while Q-10 is open: the `PaymentMethod` enum and the database rules keep it as a mobile method, but no contract accepts it. Answering Q-10 adds it to the contracts and the provider setting.
- **The business day** of a payment is the day that is open when it is recorded (spec "Payment after midnight"). Bills close before their day does (DEC-0008), so it is also the bill's day, except for a late overpayment (D9). The trigger `payment_on_open_day` refuses a payment on a closed day.
- **Tips** are `Payment.tip`, credited to the bill's `ownerId` at the time of payment, whoever took it. They are never revenue (ARCH-009 §6). A gateway tip is part of the charge: `GatewayCharge.amount` is `amountDue + tip`, and `GatewayCharge.tip` records the tip.
- **Closing frees the table.** A table is free when it has no open bill (EPIC-03/D8), so `open → paid` frees it with no other write. The board hears `bill.changed` (D14).
- Routine payments are not audited, as round approval is not (EPIC-03/D5): the `Payment` row records who, when, how and the reference, and it is immutable (D13).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0402 (PR #60):* A part of 0 santim (everything on it comped or discounted) is marked paid with no `Payment` row, because `payment_amounts` needs `amount > 0`; a tip on such a part is refused (`validation` on `tip`). `BillPayment.subtotal` counts approved and served lines, as `BillView.total` does. The lock answer for a bill that is no longer open is `conflict` with `details.reason = "closed"`.

### D5. Discounts, comps and the approval limit
- Kinds (`AdjustmentKind`): `discount_percent` (value in basis points, 1 to 10,000), `discount_amount` (value in santim) and `comp` (a line made free). A discount is on the whole bill or on one line; a comp is always on one line. An item adjustment covers the whole line, all its units. A line has at most one live (pending or applied) adjustment (`adjustment_one_live_per_line`). A reason is required (spec "Discount without reason"; CHECK `adjustment_reason`).
- **Order and clamping:** item adjustments come off their line, each clamped to the line's amount; bill adjustments then come off the rest in the order they were asked for, each clamped to what is left, so no total goes negative (CHECK `adjustment_amount`). A percentage rounds half up to the santim.
- **The limit** is `VenueSettings.discountLimit` in santim (200 ETB by default), set by admin (D12). An actor without `billing.adjustment.approve` whose adjustment would bring the applied adjustments on the bill above the limit gets `pending_approval`: the bill total is unchanged, payment is locked with "Waiting for admin approval" (D2), and every active admin gets a `discount_needs_approval` notification. The sum, not each adjustment alone, is compared, so two 150 ETB discounts cannot pass a 200 ETB limit.
- **Admin decides:** a conditional update `pending_approval → applied` or `→ declined` with `decidedById` and `decidedAt` (the loser of two decisions gets `record_changed`), which dismisses the notification for every admin. Approve recomputes the amount on the bill as it is then.
- **Remove:** an applied or pending adjustment moves to `removed` while no part is paid, by whoever may apply on that bill. Removing a pending one is how staff withdraw a request.
- Every adjustment change is audited (`adjustment.requested`, `.applied`, `.approved`, `.declined`, `.removed`) with the reason, as money given away is what the audit log is for.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0402 (PR #60):* A bill-level percentage discount is a percentage of what is left when it comes off: after item adjustments and earlier bill adjustments.
- *2026-12-27, FEATURE-0404 (PR #64):* A comp counts toward the limit like a discount. Approving does not check the limit again, and is refused when the bill has closed, has a paid part or has a waiting charge. A waiting adjustment stores `amount = 0`; the amount it would take is in the `adjustment.requested` audit entry and the notification, and is computed again on approval. Applying an adjustment does not need payment to be unlocked: it needs only that no part is paid and no charge waits.

### D6. Void
- `voidBill(ctx, billId, { reason })`, admin only (`billing.bill.void`): a conditional update `open → voided` with `voidedById`, `voidReason` and `closedAt`, refused with `conflict`, `details.reason = "bill_has_payments"` when any part has a payment (spec "Void after a partial payment"), or `"charge_pending"` while a charge waits. `bill_void_reason` already requires the reason.
- In the same transaction: the draft round is deleted (drafts have no history, EPIC-03/D4); a pending round moves to `rejected` with reason `other` and note "Bill voided"; queued, preparing, on-hold and ready tickets move to `cancelled`. The table is free (D4), and voided bills drop out of revenue on their own (ARCH-009 §6).
- Audited as `bill.voided` with the reason.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0405 (PR #65):* A void also moves the bill's due parts to `replaced` and dismisses the `discount_needs_approval` notifications of its waiting adjustments.

### D7. Day close and the opening float
- **Float:** `settings.openDay` (EPIC-03/D2) already stores it; this epic adds CHECK `business_day_money` (not negative) and nothing else.
- **Preview** (`GET /day/close`): the open bills and tabs, each with its label, owner and total (spec "Tab still open"); the totals by method; expected cash. Expected cash is ARCH-009 §6's: the float, plus every cash payment of the day and its tip, on bills and folios alike.
- **Close:** `settings.closeDay(ctx, { countedCash, note })` by `settings.day.close`, in one transaction that locks the open day's row: refuse with `conflict`, `details.reason = "open_bills"` and the list when any bill is open; compute expected cash; refuse with `validation` on `note` when the difference is not zero and there is no note (spec "Close with a difference and no note"; `business_day_note_on_difference` backs it); write one `DayMethodTotal` per method that took money (amount, tips, count, overpayments left out); then a conditional update `open → closed` with `closedAt`, `closedById`, `expectedCash`, `countedCash`, `cashDifference = counted − expected` and `closeNote`. Two cashiers closing at once give one close and one `record_changed`.
- **The closed-day record** (`GET /days/{id}`) is read-only: the day, its method totals, the cash count, the difference and the note (spec "View a closed day"). The trigger `business_day_closed_final` refuses any update of a closed day, and `day_method_total_frozen` any change to its totals, so it is never reopened. The next day opens through `settings.openDay` as before.
- Audited as `day.closed` with the cash count, the difference and the note.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0406 (PR #67):* The preview's open-bill totals are the approved and served lines less the stored `Adjustment.amount` of applied adjustments, because `settings` cannot import `billing` (billing → service → settings). A stored amount can lag until the bill's parts are next made, for example a bill percentage after a new round. Totals are listed in the order cash, card, telebirr, cbe_birr, mpesa, room, and only for methods that took money.
- *2027-01-02, the user's choice, FEATURE-0412's check (12.3), FEATURE-0406 (6.5):* `GET /days?cursor=` (`settings.day.close`) lists the closed days, newest first, 50 a page: date, who closed it and when, expected and counted cash, and the difference. The totals and the note are in the record it leads to. The open day is not in it.

### D8. Gateway charges
The flow is ARCH-006 §5. A charge belongs to one part, and `gateway_charge_one_pending_part` allows one pending charge per part (spec "One charge at a time"; "Double tap" gets `charge_pending`, 409).

- **Start** (`POST /bill-parts/{id}/charges { method, phone, tip }`): check the row rule and the lock (D1, D2) and that the part is due; resolve the method's provider (D12), refusing with `unavailable` and `details.reason = "provider_unavailable"` when it has none or it is switched off, which is where the screen offers the manual fallback. Insert the `GatewayCharge` as `pending` with our `txRef`, `expiresAt` (the provider's charge timeout from `createdAt`, 90 s for `simulated`) and the masked phone; commit; then call the provider outside the transaction. If the provider is unreachable or refuses, the charge moves to `failed` with the reason, and the answer says so. The answer is the charge with what the guest must do: a USSD prompt, a one-time code, or a payment code to enter (YagoutPay's `CBE-MB` PRN, kept in `GatewayCharge.paymentCode`). The full phone number goes to the provider and is not kept (ARCH-009 §7).
- **Code** (`POST /charges/{id}/otp { code }`): for a provider that answered with a one-time code (Chapa for some wallets), the guest types it on the staff phone. Its answer is the provider's word only; settlement still verifies.
- **Poll** (`GET /charges/{id}`, every 3 s while the sheet is open): when the charge is pending and was last checked over 3 s ago, a conditional update on `lastCheckedAt` claims the check, the server calls `verify`, and a final answer goes to `settleCharge`.
- **Webhook** (`POST /api/webhooks/payments/{provider}`, public): the adapter checks the signature (`InvalidSignatureError` → 401); the event is stored as a `GatewayEvent`, phone redacted, before it is acted on, keyed by the provider's event id or a hash of the body, so a replay hits `(provider, eventKey)` and changes nothing; the server finds the charge by `txRef`, calls `verify`, and hands the answer to `settleCharge`. It answers 200 once the event is stored, whatever settlement decides, so the provider stops retrying.
- **Sweep** (`/api/cron/charges-sweep`, every minute, advisory lock as ARCH-006 §6): verify pending charges with no news for 20 s; for one past `expiresAt` that is still pending, close it at the provider when the adapter can and move it to `expired`; verify cancelled and expired charges again while the provider may still take the money (`checkoutOpenMinutes`), so a late success is found (D9).
- **`settleCharge(chargeId, result)`**, the only way to a gateway `Payment`, in one transaction: lock the charge, then its part and bill. `chargeOutcome` (built on `@waldo/payments`' settlement rules) decides from the verified result: a success for this `txRef`, in ETB, for exactly `amount` (or `amount` plus a fee the provider says it added) settles; a pending answer waits; a failure moves a pending charge to `declined`, `failed` or `expired` with the reason; anything else is refused and logged. Settling sets the charge `succeeded` with `providerRef` and `settledAt`, inserts the `Payment` (`entry = gateway`, `reference = providerRef`, `amount = charge.amount − tip`, `tip`, `chargeId`), and pays the part and maybe the bill as D4 does. `Payment.chargeId` is unique, so a second settlement of one charge finds it done and does nothing.
- **Cancel** (`POST /charges/{id}/cancel`): a conditional update `pending → cancelled` with `cancelledById`; after commit, close it at the provider when the adapter can (best effort). The part is free for another method at once.
- **Failure reasons** shown to staff (spec "Guest declines"): declined by the guest, wrong PIN too many times, not enough balance, no answer in time, and the provider unavailable, mapped by each adapter onto the port's reasons. A `simulated` charge reproduces each of them (D11).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0407 (PR #61):* Timeouts are in seconds (`chargeTimeoutSeconds`, 30 s to 12 h), because the simulated prompt is 90 s; `checkoutOpenMinutes` is one number, as the port has no hosted channel.
- *2026-12-27, FEATURE-0410 (PR #68):* Chapa and YagoutPay charges time out after 180 s. The port's `declined` becomes `declined` (`declined_by_guest`), `timed_out` becomes `expired` and everything else `failed`; a `redirect` answer (a card form) gives `failed` (`other`). The `charges-sweep` job claims charges first and calls the providers outside its lock, and it also re-verifies `failed` charges whose reason is `provider_unavailable`. A settlement that pays a part also cancels any newer pending charge on it; the sweep still verifies that one, so its late success becomes an overpayment. A method with no provider row while the simulated provider is off, or whose provider is off, resolves to none and answers 503 `provider_unavailable`; it never falls back to `simulated`.
- *2026-12-27, DEC-0043:* Card can be charged too: with a provider set for Card, staff start a card charge with no phone, the provider answers with a card form (`redirect`) that opens on the staff phone instead of failing, and the charge settles like any other (FEATURE-0411).
- *2026-12-27, FEATURE-0411 (PR #71):* A card charge takes no phone (`ChargeInput.phone` is nullable in `@waldo/payments`; Chapa refuses a charge without one as `invalid_input`, and YagoutPay sends no `customerPhone`). Its card form comes back as `{ kind: "redirect", url }`, kept in `GatewayCharge.formUrl`. The simulated card picks its outcome from the last digit of the amount in whole birr, and its form URL is on `simulated.invalid`.
- *2026-12-28, EPIC-06 FEATURE-0605 (PR #97):* a charge may target a guest's folio (`GatewayCharge.folioId`, EPIC-06/D17). `getCharge`, `cancelCharge` and the one-time code accept a folio charge only for holders of `inn.folio.manage`; `chargeForTaker` reads the charge before the permission check to tell the two apart, and bill charges answer as before. The sweep includes folio charges. The charge view carries `folioId` for folio charges only.

### D9. Late confirmation and overpayment
- A verified success can arrive after the charge was cancelled or expired, or after the part was paid another way. `chargeOutcome` decides what it pays:
  - the part is still due, live and its bill open: the success pays the part as usual, whatever state the charge was in, so the guest is not asked to pay twice;
  - otherwise (the part paid, replaced, or the bill paid or voided): the `Payment` is recorded with `isOverpayment = true` on the charge's part, the charge moves to `succeeded`, and every active account whose role holds `billing.payment.take-any` gets an `overpayment` notification for the bill (spec "Paid twice").
- An overpayment is never revenue (ARCH-009 §6) and is listed for admin review (D10). Money is returned outside the system (DEC-0042).
- A late success with no open business day (between a close and the next open) is stored as its `GatewayEvent` and left for the sweep, which settles it once a day is open (D4's `payment_on_open_day`).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, EPIC-06 FEATURE-0605 (PR #97):* `settleCharge` gains the folio target (EPIC-06/D17): while the folio is open and the amount is at most its balance it posts the payment line; otherwise it records an overpayment with no line and notifies holders of `inn.folio.manage`, not `billing.payment.take-any`. A settlement that pays the folio cancels any other waiting charge on it that now asks more than is left.

### D10. Manual fallback and the review list
- `recordPayment` with `entry = manual` takes Card, Telebirr or CBE Birr with a reference and a reason (spec "Provider down"; `payment_reference_rules`). It is allowed whenever staff choose it, not only after a failed charge, because the server cannot tell that the guest's wallet or the POS line is down; every manual payment is listed for review. Audited as `payment.manual`.
- **Review list** (`GET /payments/review`, `billing.payment.review`): manual payments and overpayments not yet reviewed, oldest first, with the bill, the taker, the reference and the reason (index `payment_needs_review`). **Mark reviewed** (`POST /payments/{id}/review`) is a conditional update setting `reviewedAt` and `reviewedById` where `reviewedAt` is null, audited as `payment.reviewed`. It is the only change a payment ever takes (`payment_immutable`).
- *2026-12-27, FEATURE-0411 (PR #71):* A card typed with the POS reference while a provider is set for Card stays `entry = pos` but needs a reason, kept in `manualReason`; it is listed for review with the `manual` flag and audited as `payment.manual`. "A provider is set for Card" means an admin row whose provider is on and takes card: the `simulated` default with no row does not count.
- *2026-12-28, EPIC-06 FEATURE-0605 (PR #97):* the review list includes folio payments: the entry's `bill` is null and its `folio` gives `{ id, bookingId, label }`. Their `payment.manual` and `payment.reviewed` entries carry `folioId` and the folio's label, and reviewing one sends `folio.changed` instead of `bill.changed`.

### D11. Packages: `@waldo/payments`, `@waldo/chapa`, `@waldo/yagoutpay`
The user's choice: three framework-free packages with no Flamingo defaults (DEC-0023). Every value an app decides (keys, URLs, timeouts, which wallet code a method uses) is a parameter.

- **`@waldo/payments`** holds:
  - the **port** (`port/types.ts`, `port/errors.ts`), ported from maya-flix without its video specifics (`CheckoutItem` kinds, `CheckoutLine` VAT lines) and without refunds and disputes (DEC-0042). A charge input is our reference, an exact amount in minor units, the currency (`ETB`), the provider's wallet code, the payer's phone, `expiresAt`, a callback URL and string metadata. The provider answers with an action (`ussd_push`, `otp`, `payment_code`, `redirect`); `verify(ref)` gives `succeeded`, `pending`, `failed` or `cancelled` with the amount, fee and reason; `parseWebhook(raw)` checks the signature and names the payment. Optional features are `Capability`s: `otp`, `closeCheckout`, `methods`. Errors: `ProviderUnavailableError` (retryable), `InvalidSignatureError`, `PaymentNotFoundError`, `PaymentRejectedError` with a reason.
  - the **settlement rules** (`settlement/`): pure functions deciding what a verified result allows (exact amount with no ×100 tolerance, `paysExactly`, the right reference and currency, final states), which `chargeOutcome` (D8) builds on.
  - the **contract tests** (`testing/`): `describePaymentProviderContract(name, factory)`, run by each adapter against its client faked at the HTTP layer, plus a fake provider and settlement scenarios.
  - the **`simulated` provider**: no network, driven by an injected clock. It reproduces the v2 prototype: a USSD prompt that waits 90 s, then wrong PIN three times, low balance, the guest cancels, no answer (timeout) or the gateway down, each chosen by the phone number's last digit, and success otherwise after a few seconds. Its webhooks are signed with a test secret, so the same webhook route handles it.
- **`@waldo/chapa`**: a client (direct charge with USSD push or one-time code, the code validation, `verify` by `tx_ref`, the webhook check of `x-chapa-signature`, an HMAC-SHA256 of the raw body), ported from maya-flix's `packages/chapa`, and an adapter onto the port, ported from maya-flix's `chapa.adapter.ts` without NestJS. It passes the contract tests.
- **`@waldo/yagoutpay`**: a client and an adapter from YagoutPay's public API (https://portal.yagoutpay.com/docs), passing the same contract tests:
  - Token: `POST /api/v1/auth/token` with `client_id` and `client_secret`; a Bearer token that `expires_in` 3,600 s, cached until shortly before it ends. Base URL live `https://portal.yagoutpay.com/api/v1`, sandbox `https://portal.yagoutpay.com/api/sandbox/v1`.
  - Charge: `POST /checkout/sessions` (`requestId` up to 128 characters, our `txRef`; `amount` as a decimal ETB string made from santim; `successUrl`, `failUrl`, `cancelUrl`; `customerPhone`), then the direct pay `POST /checkout/sessions/{sessionId}/pay` (`paymentMethod`, `customerPhone`). The direct API must be switched on for the account by YagoutPay.
  - Verify: `GET /checkout/sessions/by-request/{requestId}`; `data.status` is one of `open`, `pending`, `completed`, `failed`, `expired`, `cancelled`, and only `completed` is paid.
  - Webhook: header `X-YagoutPay-Signature: t=…,v1=…`, where `v1` is the HMAC-SHA256 of `"{t}.{rawBody}"` with the `whsec_` secret; refused when `t` is more than 300 s from the injected clock. YagoutPay retries up to 6 times over about 9 hours, which `GatewayEvent`'s unique key absorbs.
  - Methods: `TELEBIRR`, `CBE-MB` (answers with a PRN `paymentCode` the guest enters in their bank app), `DASHEN-SUPERAPP`, `MASTERCARD`. **`CBE-MB` may not be CBE Birr** (it reads as CBE Mobile Banking): confirm with YagoutPay before CBE Birr is routed to it.
  - No refund, cancel or POS endpoint: `closeCheckout` is unsupported, so a cancelled YagoutPay charge can still be paid until its session expires and then settles as D9 says.
- **Layer rules** in `.dependency-cruiser.cjs` (ARCH-002 §2): `@waldo/payments` imports no other workspace package; `@waldo/chapa` and `@waldo/yagoutpay` import only `@waldo/payments`; only the app's composition root (`apps/web/src/server/`) imports `@waldo/chapa` and `@waldo/yagoutpay`, so `core` sees the port alone; `core/<module>/domain` and client code import none of the three. `docs/mappings/packages.md` lists them.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, DEC-0042, FEATURE-0407 (PR #61):* The port has no refund field at all, no dispute types and no OTP resend. Action kinds are `ussd_push`, `otp`, `payment_code` (YagoutPay's `CBE-MB` PRN) and `redirect`. Failed and cancelled results carry a typed `PaymentFailureReason` (`declined`, `wrong_pin`, `insufficient_balance`, `timed_out`, `unavailable`, `other`) and the provider's message. The settlement subject is the charge's state (`open`, `ended`, `settled`). The registry's error for a switched-off provider is `PaymentProviderNotEnabledError`. The simulated provider takes its timings as parameters (`promptSeconds`, `answerAfterSeconds`), supports `closeCheckout` and optional `otp` and `payment_code` methods, and is exported from the main entry, because development and e2e run it.
- *2026-12-27, FEATURE-0408 (PR #63):* `@waldo/chapa` ports direct charge only: no hosted checkout and no refunds. Failure reasons are inferred from Chapa's status and reason text, to be checked against real failures once there are keys. Chapa's refunded statuses map to `succeeded`. The app, not the package, maps methods to wallet codes, and the package logs nothing.
- *2026-12-27, FEATURE-0409 (PR #66):* `@waldo/yagoutpay` sends the amount as a JSON number in ETB, converted exactly from santim. `providerReference` is the `sessionId`; status, fee and paid-at are parsed loosely, as the full status answer is not documented. Failure reasons are inferred from its words (`expired` gives `timed_out`). `methods` is unsupported (it lists methods only on a session). `returnUrls` are required options. A 409 `payment_in_progress` on a retried charge counts as started. `checkoutOpenMinutes` is 10. The token is renewed 60 s early from `expires_in`, and a 401 other than `invalid_credentials` gets one new token.
- *2026-12-27, the user's confirmation:* YagoutPay's `CBE-MB` is CBE Birr. The open question above is closed: CBE Birr may be routed to YagoutPay, whose `CBE-MB` answers with a PRN the guest enters in the CBE Birr app (`payment_code`).

### D12. Provider setting and environment
- **Per method** (DEC-0041): the table `PaymentMethodProvider` has one row per gateway method (`telebirr`, `cbe_birr`, `mpesa`) with its provider, `version`, `updatedAt` and `updatedById`. Admin edits it with `settings.payments.manage` (version check, audited as `settings.payments-changed`), together with `VenueSettings.discountLimit`. A charge keeps its own `provider`, so a change applies to new charges only.
- **Switches** from the environment (`@waldo/env`, ARCH-006 §8): `CHAPA_ENABLED` and `YAGOUTPAY_ENABLED`, default `false`, each requiring its keys when on (`CHAPA_SECRET_KEY`, `CHAPA_WEBHOOK_SECRET`; `YAGOUTPAY_CLIENT_ID`, `YAGOUTPAY_CLIENT_SECRET`, `YAGOUTPAY_WEBHOOK_SECRET`, `YAGOUTPAY_SANDBOX`). `PAYMENTS_SIMULATED_ENABLED` defaults to `true` outside production and `false` in production; the end-to-end tests set it. The single `PAYMENT_PROVIDER` that ARCH-006 §8 lists is dropped. Keys never go in the repository or the database.
- **Resolving a method:** its row's provider if that provider is switched on; with no row, `simulated` if it is switched on; otherwise none, and the method offers only the manual fallback. Saving a provider that is switched off is refused, so the setting screen offers only those that are on.
- The app builds the providers once in `apps/web/src/server/payments.ts` and passes them to `core` in `Ctx` as a port keyed by provider (DEC-0024: two or more adapters). The mapping from a `PaymentMethod` to each provider's wallet code (`telebirr` → Chapa's `telebirr`, YagoutPay's `TELEBIRR`) lives there too.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0410 (PR #68):* The switches are in the app's schema, `apps/web/src/env-schema.ts`, not `@waldo/env` (DEC-0023): `CHAPA_ENABLED` with `CHAPA_SECRET_KEY`, `CHAPA_WEBHOOK_SECRET` and `CHAPA_BASE_URL`; `YAGOUTPAY_ENABLED` with `YAGOUTPAY_CLIENT_ID`, `YAGOUTPAY_CLIENT_SECRET`, `YAGOUTPAY_WEBHOOK_SECRET` and an explicit `YAGOUTPAY_SANDBOX` (its base URLs are `YAGOUTPAY_SANDBOX_BASE_URL` and `YAGOUTPAY_LIVE_BASE_URL`), which also needs an https `BETTER_AUTH_URL`; and `PAYMENTS_SIMULATED_ENABLED`, on by default outside production. CBE Birr is not routed to YagoutPay until YagoutPay confirms that `CBE-MB` is CBE Birr: saving it answers 422. The simulated CBE Birr answers with a one-time code (`123456`), as Chapa does; its Telebirr is a USSD push.
- *2026-12-27, the user's confirmation (D11):* CBE Birr's YagoutPay wallet code is `CBE-MB`, so admin can now pick YagoutPay for CBE Birr; saving it no longer answers 422.
- *2026-12-27, DEC-0043:* Card joins the per-method setting. YagoutPay's wallet code for Card is `MASTERCARD`; Chapa cannot be set for Card. With no provider for Card, or the provider unreachable, card falls back to the typed approval reference (`entry = pos`).

### D13. Database rules
One migration, `bill_payment`, made with `--create-only`, adds what `init` lacks; `bill_payment_permissions` grants D1's permissions (a test compares them with `SYSTEM_ROLES`).

| Rule | Enforced by |
| --- | --- |
| Provider names match the packages | `PaymentProvider` value `yagout` renamed `yagoutpay` |
| Parts can be replaced while charges point at them | `BillPartStatus` gains `replaced`; unique `(billId, index)` becomes the partial `bill_part_index_live`; CHECK `bill_part_shape` (index 1 to 20, `paidAt` set exactly when paid) |
| One payment per part, overpayments aside | partial unique `payment_one_per_part` |
| Each entry has its method and references | CHECK `payment_entry_method` (counter: cash; pos: card; gateway: a mobile method and a charge; manual: card or mobile; room_charge: room); `payment_reference_rules` replaced to refuse blank references and reasons; CHECK `payment_overpayment_gateway` |
| A payment is never edited, only reviewed | trigger `payment_immutable` (only `reviewedAt` and `reviewedById`, once; no delete) |
| No payment on a closed day | trigger `payment_on_open_day` |
| The review list is cheap | partial index `payment_needs_review` |
| A charge's tip, code and canceller | `GatewayCharge.tip`, `paymentCode`, `cancelledById`; CHECKs `gateway_charge_amounts` (amount > 0, 0 ≤ tip < amount), `gateway_charge_expiry`, `gateway_charge_method` (mobile methods), `gateway_charge_settled` |
| Adjustments make sense | CHECKs `adjustment_value` (percent 1 to 10,000 bp; amount > 0; comp on a line with value 0), `adjustment_reason`, `adjustment_decided`; partial unique `adjustment_one_live_per_line` |
| A closed bill says when; a voided one by whom | CHECKs `bill_closed_at`, `bill_voided_by` |
| A closed day is complete and final | CHECKs `business_day_money`, `business_day_closed_shape` (`cashDifference = countedCash − expectedCash`); triggers `business_day_closed_final`, `day_method_total_frozen` |
| The limit is not negative | CHECK `venue_settings_discount_limit` |
| Provider per method | table `PaymentMethodProvider`, CHECK `payment_method_provider_method` |

- A trigger's error is SQLSTATE 23514 with a message starting with its name, as `ticket_needs_approved_round`'s is (EPIC-03/D5, first amendment); only a bug reaches one, so it maps to a 500.
- Contracts in `@waldo/contracts`: `billing.ts` (methods, entries, adjustments, parts, payments, the bill's payment view, splits, void, the review list, the payment settings), `charges.ts` (charge view, start, code, statuses and failure reasons) and the day close in `day.ts` (preview, close, closed-day record). The audit vocabulary gains D5's, D7's, D10's and D12's actions and the entity types `adjustment`, `charge` and `settings`.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0410 (PR #68):* `GatewayCharge.otpLength` (migration `20261226190000_gateway_charge_otp`, CHECK `gateway_charge_otp_length`), so a charge waiting for a one-time code shows the code entry again after a reload.
- *2026-12-27, FEATURE-0411 (PR #71):* Migration `card_charges`: `gateway_charge_method`, `payment_method_provider_method` and `payment_entry_method`'s `gateway` case allow `card`; `GatewayCharge.phoneMasked` is nullable, with CHECK `gateway_charge_phone` (a phone exactly when the method is not card); `GatewayCharge.formUrl` with CHECK `gateway_charge_form_url` (card only, never blank, never with `paymentCode` or `otpLength`); `payment_needs_review` also covers a `pos` payment with a `manualReason`.

### D14. Signals and idempotency
| Action | Signal and topics |
| --- | --- |
| Make or replace parts, apply, approve, decline or remove an adjustment | `bill.changed` on `floor`, `cashier` |
| Record a payment, settle a charge, close or void a bill | `bill.changed` on `floor`, `cashier` |
| Void with tickets cancelled, rounds rejected | also `ticket.changed` on each station and `round.changed` on `cashier`, `floor` |
| Start, cancel or settle a charge, a code entered | `charge.changed` on `cashier` and `user:{requester}`, carrying the charge on the requester's own topic (DEC-0039) |
| Adjustment waiting, overpayment | the notification on each recipient's `user:{id}` (EPIC-03/D7) |
| Close the day | `day.changed` on `cashier`, `floor` |

- `charge.changed` is the one new signal type; the sheet stops polling once it hears a final state.
- Record payment, split, apply, approve, decline and remove an adjustment, start, cancel and code a charge, void, close the day and mark reviewed accept an `Idempotency-Key` (DEC-0038). The webhook is idempotent through `GatewayEvent`'s unique key, the settlement through `Payment.chargeId`, and the provider call through our `txRef`.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0405 (PR #65):* A void's `ticket.changed` also goes to `floor`, as every other ticket change does (EPIC-03/D9).
- *2026-12-27, FEATURE-0410 (PR #68):* Starting, ending or cancelling a charge, and marking a payment reviewed, also add `bill.changed`, because the payment view changes.
- *2026-12-30, the user's request, after FEATURE-0306:* the `bill.changed` of a bill that is paid (its last part) or voided also goes to `user:{owner}`, because a bartender does not hear `floor` (EPIC-03/D9). A payment that leaves the bill open does not: the owner's bill screen shows no payments.
- *2026-12-28, EPIC-06 FEATURE-0605 (PR #97):* a folio charge's `charge.changed` goes on `frontdesk` and `user:{requester}`, not `cashier`, with `folio.changed` on `frontdesk`.

### D15. Screens
- The payment sheet on `/floor/bills/[id]` (waiter and bartender, 375 px) and `/cashier` (768 px): the lock message, totals with adjustments, splits, method choice, the waiting-for-guest state with cancel, failure reasons with retry or another method, and the manual fallback.
- Adjustment approvals for admin from the notification; void on the bill for admin.
- Day close on `/cashier`: the open bills, the count, the difference and the note; closed days read-only.
- `/admin/payments`: the review list; `/admin/payment-settings`: the discount limit and the provider per method.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-30, the user's choice, FEATURE-0402 (2.8):* the cashier reaches a bill from an "Open bills" list on `/cashier`, read from `GET /day/close` (D7), which has every open bill and tab with its total after discounts. The sheet opens there; the cashier has no `/floor/bills/[id]`. The list does not say which bills are fully served; the sheet's lock message does.

## Risks / Trade-offs

- **[A provider confirms after the guest paid another way]** → Recorded and flagged, never lost (D9); the cashier is alerted and admin reviews it. Money goes back by hand (DEC-0042).
- **[A webhook never arrives]** → Polling while the sheet is open and the sweep every minute reach the same settlement (D8).
- **[Manual entries can be invented]** → Each needs a reference and a reason, is audited, and stays on admin's review list until checked (D10).
- **[Item adjustments cover a whole line]** → A comp on one of two Tiramisus needs the line split when ordering. Line-level keeps the totals and the split rules simple.
- **[The limit counts the bill's sum]** → Stricter than comparing each adjustment alone; it stops a large discount being cut into small ones.
- **[YagoutPay cannot cancel a session]** → A cancelled charge can still be paid until the session expires; D9 handles it.
- **[CBE Birr through YagoutPay shows a code, not a prompt]** → `CBE-MB` answers with a PRN the guest enters in the CBE Birr app; the sheet shows it (`payment_code`) while the charge waits.

## Migration Plan

1. `bill_payment` and `bill_payment_permissions`, made with `--create-only` (D13). Existing rows pass the new CHECKs: no bill is closed and no day is closed outside tests before this epic.
2. `pnpm db:seed` gains a demo extension: provider rows for `simulated`, and a few paid and split bills on the demo day (FEATURE-0412).
3. Rollback: deploy the previous build. The new rules refuse only states the previous build never creates; the renamed enum value is unused before this epic.

## Open Questions

- Whether cash tips go into the drawer: assumed yes, as ARCH-009 §6 says; expected cash counts them.
