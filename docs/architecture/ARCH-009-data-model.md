---
id: ARCH-009
title: Data model
status: draft
updated: 2027-01-01
---

# ARCH-009 · Data model

Entities, state machines and where each rule is enforced. The schema itself is in [`packages/db/prisma/schema/`](../../packages/db/prisma/schema/) (44 models, 9 files), and the rules Prisma cannot express (partial unique indexes, exclusion constraints, append-only triggers) are at the end of the `init` migration (and, for `section_name_live`, in `section_soft_removal`; for `round_one_draft_per_bill` and `ticket_needs_approved_round`, in `table_service`; for the reservation shape rules, in `lounge_reservations`) in [`packages/db/prisma/migrations/`](../../packages/db/prisma/migrations/). Both were checked against PostgreSQL 18: the schema validates, the migration applies cleanly, and smoke tests confirmed the one-open-day index, the live-label index, one open bill per table, the bill shape check, the reservation overlap exclusion and the append-only trigger. The decisions behind it are DEC-0018, DEC-0020 and DEC-0021.

## 1. Conventions

| Topic            | Rule                                                                                                                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Money            | `Int` santim (1 ETB = 100 santim). No floats or decimals. One row holds up to 21,474,836.47 ETB; totals are summed in SQL as `bigint`. Formatting lives in `@waldo/shared` (`formatEtb`). |
| Percentages      | Basis points (`1000` = 10%).                                                                                                                                                              |
| Stock quantities | `Int` in the item's base unit: `ml`, `g` or `piece`.                                                                                                                                      |
| Ids              | UUID v7 (`@default(uuid(7)) @db.Uuid`), so they sort by time. Append-heavy ledgers (AuditEntry, StockMovement, RoomStatusLog) use `BigInt` autoincrement.                                 |
| Human numbers    | `Bill.number`, `BusinessDay.number` (sequences); `Ticket.number` per business day and station from `TicketCounter` (DEC-0034).                                                            |
| Time             | Every instant is `timestamptz`. Nights and business dates are `date`. Business time zone: `Africa/Addis_Ababa` (VenueSettings).                                                           |
| Names            | Prisma defaults: PascalCase tables, camelCase columns (quoted in raw SQL). Case-insensitive names use `citext`.                                                                           |
| Concurrency      | State changes: `UPDATE … WHERE status = <expected>`. Whole-record edits: `version` column. Zero rows updated → `record_changed`.                                                          |
| Snapshots        | A bill line copies item name, serve name, station and price when it is added. Menu edits never rewrite history.                                                                           |
| Deletion         | Hard delete only for things never referenced (FK `Restrict` refuses the rest). Tables, rooms and menu items use `removedAt` / `hiddenAt`. Ledgers are append-only.                        |

## 2. Entity map

### 2.1 Floor, service and billing

```mermaid
erDiagram
  Section ||--o{ DiningTable : has
  User |o--o{ DiningTable : "assigned waiter"
  DiningTable ||--o{ Bill : "table bills"
  DiningTable ||--o{ TableCall : "guest calls"
  User ||--o{ Bill : owns
  BusinessDay ||--o{ Bill : "opened in"
  Bill ||--o{ Round : "items in rounds"
  Round ||--o{ RoundItem : lines
  Round ||--o{ Ticket : "one per station"
  BusinessDay ||--o{ Ticket : "numbered in"
  BusinessDay ||--o{ TicketCounter : "counts per station"
  Ticket ||--o{ RoundItem : prepares
  MenuServe ||--o{ RoundItem : "sold as"
  Bill ||--o{ Adjustment : "discounts, comps"
  RoundItem |o--o{ Adjustment : "item-level"
  Bill ||--o{ BillPart : "split into"
  BillPart ||--o{ BillPartLine : "by-item split"
  RoundItem ||--o{ BillPartLine : assigned
  BillPart ||--o{ Payment : "paid by"
  BillPart ||--o{ GatewayCharge : "push charges"
  GatewayCharge |o--o| Payment : "confirmed as"
  GatewayCharge ||--o{ GatewayEvent : "webhooks, checks"
  BusinessDay ||--o{ Payment : "belongs to"
  BusinessDay ||--o{ DayMethodTotal : "frozen at close"
```

### 2.2 Menu and stock

```mermaid
erDiagram
  MenuCategory |o--o{ MenuCategory : "sub-categories"
  MenuCategory ||--o{ MenuItem : groups
  MenuItem ||--|{ MenuServe : "sold as (Single, Double, Bottle…)"
  MenuServe ||--o{ ServeComponent : recipe
  StockItem ||--o{ ServeComponent : "used in"
  StockItem ||--o{ StockMovement : ledger
  Ticket |o--o{ StockMovement : "consumes"
```

### 2.3 Inn, lounge and public requests

```mermaid
erDiagram
  RoomType ||--o{ Room : "rooms of type"
  RoomType ||--o{ Booking : "booked as"
  Room |o--o{ Booking : "assigned room"
  Guest ||--o{ Booking : stays
  Booking ||--o| Folio : "opened at check-in"
  Folio ||--o{ FolioLine : "append-only lines"
  Folio ||--o{ Payment : "folio payments"
  Payment |o--o{ FolioLine : "room charge (one per folio) / payment line"
  FolioLine |o--o| FolioLine : reverses
  Booking ||--o{ RoomMove : moves
  Room ||--o{ RoomStatusLog : "status history"
  Section |o--o{ Reservation : "section booking"
  DiningTable |o--o{ Reservation : "table booking"
  Reservation |o--o| Bill : "seated as"
  BookingRequest |o--o| Booking : "confirmed as"
  BookingRequest |o--o| Reservation : "confirmed as"
```

User (staff) is linked to almost everything as an actor. Those edges are left out of the diagrams.

## 3. Models by area

### 3.1 Staff and operations

| Model                                  | Key fields                                                                                                                                                                                                          | Notes                                                                                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **User**                               | `email` (citext, unique), `role` (a `Role.key`), `banned`, `mustChangePassword`, `version`                                                                                                                          | Better Auth core + admin plugin. Deactivate = ban, which revokes sessions.                                                                            |
| **Role**                               | `key` (primary key), `name` (citext, unique), `system`, `version`                                                                                                                                                   | The 7 system roles are seeded. One held by an account cannot be deleted.                                                                              |
| RolePermission                         | `roleKey`, `permission`, `scope?`                                                                                                                                                                                   | One row per role, permission and scope, a null scope included (`NULLS NOT DISTINCT`). Admin has none: it holds everything in code (ARCH-005).         |
| Session, Account, Verification         | Better Auth                                                                                                                                                                                                         | Account holds the scrypt hash.                                                                                                                        |
| **VenueSettings**                      | `discountLimit`, `lateTicketMinutes`, `reservationDefaultMinutes`, `checkInTime`, `checkOutTime`, `publicRequestsPerPhoneDay`, the site facts `siteHeadline`, `siteAddress`, `siteHours`, `sitePhone`, `siteMapUrl` | Single row (`CHECK id = 1`). Q-04 and Q-05 defaults live here. CHECKs on the site texts' lengths and on the per-phone limit (EPIC-08/D17, D21).       |
| **BusinessDay**                        | `status`, `openingFloat`, `expectedCash`, `countedCash`, `cashDifference`, `closeNote`                                                                                                                              | One open at a time. Closing needs zero open bills, and a note when the difference is not zero. Never reopened.                                        |
| DayMethodTotal                         | `(businessDayId, method)`, `amount`, `tips`, `count`                                                                                                                                                                | Frozen totals for the read-only day-close record.                                                                                                     |
| **AuditEntry**                         | `actorId?`, `actorLabel`, `action`, `entityType/Id`, `before`, `after`, `reason`, `category`, `outcome`, `severity`, `metadata`, `requestId`, `ipAddress`, `userAgent`                                              | Append-only (trigger + grants).                                                                                                                       |
| **FeatureFlag**, **FeatureFlagTarget** | `key`, `enabled`, `defaultValue`, `startsAt?`, `endsAt?`; targets `targetType` (user, role), `subjectId`, `value`                                                                                                   | A key with no row answers its declared default (DEC-0026). Window `CHECK`.                                                                            |
| Notification                           | `recipientId`, `kind`, `href`, `dismissedAt`                                                                                                                                                                        | Waiter alerts stay until dismissed.                                                                                                                   |
| IdempotencyKey                         | `(callerId, key)`, `fingerprint`, `status?`, `body?`, `expiresAt`                                                                                                                                                   | The first answer to a write sent with an `Idempotency-Key`, replayed for a repeat (EPIC-03/D9). Expires after 24 hours; the daily cleanup deletes it. |

### 3.2 Menu

| Model            | Key fields                                         | Notes                                                                                                                              |
| ---------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **MenuCategory** | `name`, `parentId?`, `sortOrder`                   | One nesting level ("Alcohol drinks" › "Cocktails"), as in the v2 bar screen.                                                       |
| **MenuItem**     | `station`, `tags[]`, `soldOutReason?`, `hiddenAt?` | Sold out = `soldOutReason` set (`manual` or `out_of_stock`). Hidden = `hiddenAt` set. Deletable only if no RoundItem refers to it. |
| **MenuServe**    | `name`, `price > 0`                                | Each item has 1 or more serves. Simple items have "Regular"; spirits have Single 40 ml, Double 80 ml and Bottle.                   |
| ServeComponent   | `(serveId, stockItemId)`, `quantity`               | Recipe: base units used per serve.                                                                                                 |

### 3.3 Floor and service

| Model           | Key fields                                                                                                                         | Notes                                                                                                                           |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **Section**     | `name` (unique among live sections), `sortOrder`, `removedAt?`                                                                     | Soft-removed (EPIC-02/D8); removal refused while it has live tables.                                                            |
| **DiningTable** | `label` (unique among live tables), `seats`, `waiterId?`, floor-plan box, `qrCode` (unique, random)                                | Replacing `qrCode` disables the old QR. Soft-removed.                                                                           |
| **Bill**        | `kind: table or tab`, `tableId?`, `tabName?`, `ownerId`, `status`, `businessDayId`                                                 | One open bill per table (partial unique). Moving a tab to a table sets `tableId` and `kind = table`.                            |
| **Round**       | `seq`, `status`, `rejectReason`, `rejectNote`                                                                                      | `rejectNote` is required for `other`.                                                                                           |
| **RoundItem**   | snapshot `itemName`, `serveName`, `station`, `unitPrice`; `quantity`; `ticketId?`                                                  | `ticketId` is set at approval.                                                                                                  |
| **Ticket**      | `businessDayId`, `station`, `number` (unique per day and station), `status`, `holdReason?`, `chasedAt?`, `remakeOfId?`, timestamps | Shown as `B-12` or `K-104`. "Late" = `now - approvedAt > lateTicketMinutes`, computed, not stored.                              |
| TicketCounter   | `(businessDayId, station)`, `last`                                                                                                 | Upserted with `last = last + 1 … RETURNING last` inside the approval transaction; a new day starts at 1 (DEC-0034, EPIC-03/D5). |
| **TableCall**   | `tableId`, `status`                                                                                                                | One open call per table (partial unique).                                                                                       |

### 3.4 Billing

| Model             | Key fields                                                                                                                                              | Notes                                                                                                                                                                                                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Adjustment**    | `kind` (`discount_percent`, `discount_amount`, `comp`), `value`, `amount`, `reason`, `status`                                                           | Above `discountLimit` → `pending_approval` and totals unchanged until an admin decides. `amount` is clamped so no total goes negative.                                                                                                                                                                                                                           |
| **BillPart**      | `index`, `mode` (`whole`, `even`, `by_item`), `amountDue`, `status`                                                                                     | An unsplit bill has one `whole` part. Even split puts leftover santim in part 1. While no part is paid a new split, a new round or a void moves the live parts to `replaced` (kept, since charges point at them); the index is unique among live parts. A part of 0 santim is paid with no `Payment`.                                                            |
| BillPartLine      | `(partId, roundItemId)`, `quantity`                                                                                                                     | For `by_item`: each line's quantities across parts must add up to the line quantity, checked in the domain before payment.                                                                                                                                                                                                                                       |
| **Payment**       | `billPartId` xor `folioId`, `method`, `entry`, `amount`, `tip`, `reference`, `manualReason`, `isOverpayment`, `businessDayId`                           | Immutable. `entry` says how it was confirmed (`counter`, `gateway`, `pos`, `manual`, `room_charge`); CHECKs enforce the reference rules.                                                                                                                                                                                                                         |
| **GatewayCharge** | `provider`, `method`, target, `amount`, `phoneMasked`, `txRef` (unique), `providerRef`, `status`, `expiresAt`, `paymentCode?`, `otpLength?`, `formUrl?` | One pending charge per part or folio (partial unique). The full phone number is not stored, and a card charge has none (`gateway_charge_phone`). `formUrl` is a card charge's card form (`gateway_charge_form_url`). `paymentCode` is a code the guest enters (YagoutPay's PRN) and `otpLength` says a one-time code is awaited, so the sheet survives a reload. |
| GatewayEvent      | `(provider, eventKey)` unique, `payload`                                                                                                                | Raw webhook or verify answer, stored before it is acted on. Replays are ignored.                                                                                                                                                                                                                                                                                 |

### 3.5 Lounge and requests

| Model              | Key fields                                                                                                                                                                                                                                                                                            | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Reservation**    | `guestName`, `phone`, `partySize`, `startsAt`, `endsAt`, `sectionId?`, `tableId?`, `status`, `overCapacityOk`, `note?`, `billId?`, `createdById`, `seatedAt?`, `seatedById?`, `endedAt?`, `version`                                                                                                   | Booked for a section or a table (exactly one, checked by the domain). Exclusion constraint: live reservations on one table never overlap (`[start, end)`, so back-to-back slots are allowed). Seating sets `tableId`, `billId`, `seatedAt` and `seatedById`; ending sets `endedAt`. Relations to `User` are named `ReservationCreator` and `ReservationSeater`.                                                                                                                                                                                                                                                                                                                                         |
| **BookingRequest** | `kind` (`room` or `lounge`), `guestName`, `phone`, `partySize`, `note?`, `checkInDate` and `checkOutDate` or `startsAt`, preferred `roomTypeId` or `sectionId`, `status` (`open`, `confirmed`, `declined`), `declineReason?`, `decidedById?`, `decidedAt?`, `bookingId?`, `reservationId?`, `version` | Holds nothing: a room or table is held only by the booking or reservation that confirms it, saved or linked in the same transaction. CHECKs (migration `public_site`): the phone is normalised (`^\+[0-9]{8,15}$`); each kind has only its own fields; only a decided request has `decidedAt`, and an open one has no reason and no link; a confirmed request links exactly the booking or reservation of its kind, and a declined one links nothing. `bookingId` and `reservationId` are unique. Indexes `(status, createdAt)`, `(status, decidedAt)` and `(phone, createdAt)`, the last for the per-phone limit (EPIC-08/D2, D5, D21). There is no expired state: a past request shows "Date passed". |

### 3.6 Inn

| Model         | Key fields                                                                                                                                                                                                 | Notes                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **RoomType**  | `name`, `maxGuests`, `nightlyRate`                                                                                                                                                                         | The rate is read when a night is posted; posted nights keep their amount.                                                                                                                                                                                                                                                                                                                                    |
| **Room**      | `number` (unique among live rooms), `floor`, `roomTypeId`, `status`, `outOfOrderNote`, `version`                                                                                                           | Status values: `ready`, `occupied`, `dirty`, `cleaning`, `out_of_order` (a note is required). A new room starts `ready`.                                                                                                                                                                                                                                                                                     |
| RoomStatusLog | `from`, `to`, `note`, `actorId`, `at`                                                                                                                                                                      | Append-only history; its latest row per room is the housekeeping board's "last change". A note sent with any change is kept here; `Room.outOfOrderNote` is set only by out of order.                                                                                                                                                                                                                         |
| **Guest**     | `fullName`, `surname` (citext), `phone`, `idDocumentType`, `idNumber`                                                                                                                                      | PII: only front desk and admin contracts include phone and ID.                                                                                                                                                                                                                                                                                                                                               |
| **Booking**   | `guestId`, `roomTypeId`, `roomId?`, `guests`, `checkInDate`, `checkOutDate`, `status`, `note?`, `createdById`, `checkedInAt?`, `checkedInById?`, `checkedOutAt?`, `checkedOutById?`, `endedAt?`, `version` | Nights are `[checkIn, checkOut)`. An exclusion constraint stops a room from being in two live bookings on one night. A late arrival's check-in moves `checkInDate` to the day it checks in, and an early departure's check-out moves `checkOutDate` to the day after the last night posted. A move with `rate: "new"` sets `roomTypeId` to the new room's type. `endedAt` is set only by cancel and no-show. |
| RoomMove      | `bookingId`, `fromRoomId`, `toRoomId`, `reason`, `actorId`                                                                                                                                                 | The folio stays on the booking.                                                                                                                                                                                                                                                                                                                                                                              |
| **Folio**     | `bookingId` (1:1), `status`, `openedAt`, `closedAt?`                                                                                                                                                       | Balance = `SUM(FolioLine.amount)`, never below zero. Opens at check-in; check-out needs balance 0 and no waiting charge.                                                                                                                                                                                                                                                                                     |
| **FolioLine** | `kind` (`night`, `room_charge`, `payment`, `reversal`), `amount` (signed), `description`, `nightDate?`, `paymentId?`, `reversesId?`, `reason`, `postedById?`, `businessDayId?`                             | Append-only. `(folioId, nightDate)` is unique, so the nightly job can rerun safely. `postedById` is null only for a night the job posted. A payment has one `payment` line; a room charge's payment may have one `room_charge` line on each of two folios, when it is moved (unique `(folioId, paymentId)`). Corrections are reversal lines.                                                                 |

### 3.7 Stock (epic 9, `add-stock`)

| Model              | Key fields                                                                                                                                                  | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **StockItem**      | `name`, `station`, `unit` (`ml`, `g`, `piece`), `category?`, `packSize?`, `packLabel?`, `onHand`, `lowAt`, `lossBp`, `countedAt?`, `archivedAt?`, `version` | `onHand` is a cache of the ledger, moved only by `applyMovements` in the same transaction; it may go below zero ("Count needed"). `lossBp = 1200` models the 12% foam and line loss on draft. CHECKs (migration `stock`): the texts' lengths, a pack has both size and label, `lowAt` is not negative and `lossBp` is 0 to 5,000 (`stock_item_texts`, `stock_item_pack`, `stock_item_levels`).                                                                                                     |
| **StockMovement**  | `kind` (`receive`, `consume`, `waste`, `count_adjust`, `reverse`), signed `quantity`, `ticketId?`, `businessDayId?`, `reason?`, `actorId`, `at`             | Append-only (a trigger, and no UPDATE or DELETE for `flamingo_app`). CHECKs: each kind's sign (`stock_movement_sign`), a ticket on every `consume` and `reverse` and on nothing else (`stock_movement_ticket`), a reason for `waste` and `count_adjust` (`stock_movement_reason`), and its length. The partial unique index `stock_movement_consume_once` lets a ticket use one stock item once. Indexes `(stockItemId, at)` for the history and `(businessDayId, stockItemId)` for the day's use. |
| **ServeComponent** | `serveId`, `stockItemId`, `quantity`                                                                                                                        | A serve's recipe. Positive and capped (`serve_component_positive`, `serve_component_max`). A ticket line uses ceil(quantity × the line's quantity × (1 + `lossBp`/10,000)) of each component, rounded up once per line, and the lines are summed into one `consume` row per stock item (EPIC-09/D3).                                                                                                                                                                                               |

When every live serve of an item has a recipe and none has a serving left, while the `stock` flag is on for the venue, the item gets `soldOutReason = out_of_stock` through `menu.setStockSoldOut`; stock coming back, or the flag switched off, clears only that reason, never a manual one (EPIC-09/D5, D19).

## 4. State machines

```mermaid
stateDiagram-v2
  direction LR
  state "Round" as R {
    [*] --> draft
    draft --> pending: owner sends
    draft --> [*]: last item removed
    pending --> approved: cashier approves → tickets
    pending --> rejected: cashier rejects (reason)
    rejected --> draft: owner edits
    approved --> served: every ticket served
  }
```

```mermaid
stateDiagram-v2
  direction LR
  state "Ticket" as T {
    [*] --> queued: round approved
    queued --> preparing
    preparing --> on_hold: reason
    on_hold --> preparing
    queued --> on_hold
    preparing --> ready: stock consumed
    queued --> ready
    ready --> served: owner picks up
    queued --> served: bartender serves own tab (one step)
    ready --> preparing: recall / remake
    queued --> cancelled
  }
```

```mermaid
stateDiagram-v2
  direction LR
  state "Bill" as B {
    [*] --> open
    open --> paid: every part paid
    open --> voided: admin, no payments, reason
  }
  state "GatewayCharge" as G {
    [*] --> pending
    pending --> succeeded: provider verified
    pending --> declined
    pending --> failed
    pending --> expired: past expiresAt
    pending --> cancelled: staff cancel
    cancelled --> succeeded: late confirm
    expired --> succeeded: late confirm
    declined --> succeeded: late confirm
    failed --> succeeded: late confirm
  }
```

```mermaid
stateDiagram-v2
  direction LR
  state "Booking" as K {
    [*] --> booked
    booked --> checked_in: ready room assigned, folio opened
    booked --> cancelled
    booked --> no_show: after check-in date
    checked_in --> checked_out: balance 0, room → dirty
  }
  state "Room" as M {
    ready --> occupied: check-in / move
    occupied --> dirty: check-out / move
    dirty --> cleaning
    cleaning --> ready
    ready --> out_of_order: note
    dirty --> out_of_order: note
    cleaning --> out_of_order: note
    out_of_order --> dirty: fixed
  }
```

```mermaid
stateDiagram-v2
  direction LR
  state "Reservation" as V {
    [*] --> booked
    booked --> seated: from 2 h before the start, bill opened
    booked --> cancelled: note
    booked --> no_show: after the start
    seated --> completed: bill paid or voided
  }
```

A reservation's window can change only while it is `booked` (EPIC-05/D7). "Left without ordering" voids the empty bill, which completes the reservation (EPIC-05/D9).

A cancelled, expired, declined or failed `GatewayCharge` moves to `succeeded` only when the provider confirms afterwards (found by the webhook or the `charges-sweep` job). It pays the part when the part is still due and the bill open; otherwise it records a payment flagged `isOverpayment` and alerts the cashier (EPIC-04/D9, spec "Late confirmation").

## 5. Where each rule is enforced

The database enforces what must never be wrong, even after a bug. The domain enforces everything that needs a message or a choice.

| Spec rule                                                                             | Enforced by                                                                                                                       |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| One open business day                                                                 | partial unique `business_day_one_open`                                                                                            |
| Day close note when cash differs                                                      | CHECK `business_day_note_on_difference` + domain message                                                                          |
| Day close needs no open bills/tabs                                                    | domain (lists what is open)                                                                                                       |
| Table labels unique                                                                   | partial unique `dining_table_label_live` (citext)                                                                                 |
| Section names unique                                                                  | partial unique `section_name_live` (citext)                                                                                       |
| One open bill per table                                                               | partial unique `bill_one_open_per_table`                                                                                          |
| Table bill has a table, tab has a name                                                | CHECK `bill_kind_shape`                                                                                                           |
| Round "other" rejection needs a note                                                  | CHECK `round_reject_note` + domain message                                                                                        |
| One draft round per bill                                                              | partial unique `round_one_draft_per_bill`                                                                                         |
| No ticket without an approved round, on its bill's day                                | trigger `ticket_needs_approved_round`                                                                                             |
| Ticket numbers count up per day and station                                           | `TicketCounter` row lock + unique `(businessDayId, station, number)`                                                              |
| One open guest call per table                                                         | partial unique `table_call_one_open`                                                                                              |
| Price changes don't touch past rounds                                                 | RoundItem price snapshot                                                                                                          |
| Item on a past bill can't be deleted                                                  | FK `Restrict` from RoundItem → domain offers "Hide"                                                                               |
| Payment unlocks only when all served                                                  | domain (round statuses)                                                                                                           |
| Every item in exactly one split part                                                  | domain, before any payment                                                                                                        |
| Discount never makes a total negative                                                 | domain clamp + CHECK `amount >= 0`                                                                                                |
| Card needs POS approval ref; manual needs ref and reason                              | CHECK `payment_reference_rules`                                                                                                   |
| One waiting charge per part                                                           | partial unique `gateway_charge_one_pending_part`                                                                                  |
| Paid only when the provider confirms                                                  | domain: `settleCharge` calls `verify()` before any Payment insert                                                                 |
| A payment is never edited                                                             | trigger `payment_immutable`                                                                                                       |
| One payment per part (overpayments aside)                                             | partial unique `payment_one_per_part`                                                                                             |
| Payments only on the open business day                                                | trigger `payment_on_open_day`                                                                                                     |
| An overpayment is a gateway payment                                                   | CHECK `payment_overpayment_gateway`                                                                                               |
| Manual payments, overpayments and typed cards with a reason are listed until reviewed | partial index `payment_needs_review` (`reviewedAt IS NULL`)                                                                       |
| One live adjustment per line; a reason on every adjustment                            | partial unique `adjustment_one_live_per_line`, CHECK `adjustment_reason`                                                          |
| Live part indexes unique; replaced parts kept                                         | partial unique `bill_part_index_live`                                                                                             |
| A closed day is final, and its method totals frozen                                   | trigger `business_day_closed_final`, trigger `day_method_total_frozen`                                                            |
| A provider is set only for gateway methods                                            | CHECK `payment_method_provider_method` (`card`, `telebirr`, `cbe_birr`, `mpesa`); which provider can charge which is the domain's |
| Webhook replays ignored                                                               | unique `(provider, eventKey)`                                                                                                     |
| No overlapping table reservations                                                     | exclusion `reservation_no_overlap` (btree_gist) + domain pre-check naming the clash                                               |
| A seated or completed reservation has its table, bill and who seated it               | CHECK `reservation_seated_shape`                                                                                                  |
| An ended reservation says when, and only an ended one                                 | CHECK `reservation_ended_at`                                                                                                      |
| A reservation lasts 30 minutes to 12 hours; the default length is in that range       | CHECK `reservation_length`, CHECK `venue_settings_reservation_minutes`                                                            |
| A section is not removed while a booked section reservation has not ended             | domain (`venue.removeSection`)                                                                                                    |
| Room not double-booked                                                                | exclusion `booking_room_no_overlap`; by-type bookings: `SELECT … FOR UPDATE` on the RoomType row, then count free rooms per night |
| Nightly charge posted once                                                            | unique `(folioId, nightDate)`                                                                                                     |
| Folio lines never edited                                                              | trigger `folio_line_append_only`                                                                                                  |
| Audit never edited                                                                    | trigger + `REVOKE UPDATE, DELETE` from the app role                                                                               |
| Out-of-order room has a note                                                          | CHECK `room_ooo_note`                                                                                                             |
| A stay has its room and who checked it in; only an ended booking has `endedAt`        | CHECK `booking_stay_shape`, CHECK `booking_ended_at`                                                                              |
| A booking is 1 to 20 guests and at most 60 nights                                     | CHECK `booking_guests`, CHECK `booking_length`                                                                                    |
| A room type has room on every night it is booked                                      | domain, under the RoomType row lock (D7); an out-of-order room is not counted                                                     |
| A closed folio says when                                                              | CHECK `folio_closed_at`                                                                                                           |
| Only the night audit posts without a poster                                           | CHECK `folio_line_poster` (`postedById` null only for `night`)                                                                    |
| A payment is on a folio once; a room charge once per folio                            | partial unique `folio_line_payment_once` on `(paymentId)` where `kind = 'payment'`, unique `(folioId, paymentId)`                 |
| A folio never owes the guest                                                          | domain: payments and charges up to the balance; `would_owe_guest` refuses a reversal                                              |
| A room status change changes something                                                | CHECK `room_status_log_change`                                                                                                    |
| The check-in and check-out times are times                                            | CHECK `venue_settings_inn_times`                                                                                                  |
| Guest ID and phone only for front desk/admin                                          | API response schemas per role (contracts)                                                                                         |
| Five public requests per phone per 24 h                                               | domain count on index `(phone, createdAt)`                                                                                        |

The shape CHECKs that need no message (`adjustment_value`, `adjustment_decided`, `bill_part_shape`, `bill_closed_at`, `bill_voided_by`, `business_day_money`, `business_day_closed_shape`, `gateway_charge_amounts`, `gateway_charge_expiry`, `gateway_charge_method`, `gateway_charge_settled`, `gateway_charge_otp_length`, `gateway_charge_phone`, `gateway_charge_form_url`, `payment_entry_method`, `venue_settings_discount_limit`) are in the `bill_payment`, `gateway_charge_otp` and `card_charges` migrations (EPIC-04/D13); `reservation_guest_name` and the partial index `reservation_live_by_start` are in `lounge_reservations` (EPIC-05/D15); `guest_names`, `guest_id_document` (type and number both or neither, the number not blank), `room_type_name`, `room_number_shape` (trimmed, at most 10 characters), `folio_line_description`, the partial index `booking_live_by_dates` and the index `(roomId, checkInDate)` are in `inn_stays` (EPIC-06/D25). The booking lists' past view orders by `COALESCE(checkedOutAt, endedAt)` with no index for it, which one venue's volume does not need yet.

## 6. Money definitions (reporting)

The rules every report, the dashboard and the exports share (EPIC-07/D4, D5, D9). `packages/core/src/reporting/repositories/money.ts` holds them as SQL the reports compose, so they always agree. Sums are `bigint`: a year of santim passes `int4`.

- **Bill total** = Σ line (`unitPrice × quantity`) − Σ applied item adjustments − applied bill adjustments.
- **Every figure has one date** in the venue's time zone: a bill's money and its payments by their business day's `businessDate` (a payment at 01:00 belongs to the day that was open), a night by its `nightDate`, an audit entry by the local date of `at` (EPIC-07/D3).
- **A counted bill payment** is a `Payment` on a bill part of a `paid` bill, not an overpayment, and, for method `room`, only while one of its `room_charge` folio lines is not reversed. A room charge moved to the right room counts once; one reversed with no new room is written off, amount and tip, and listed as an exception.
- **Revenue** = food and drink + room nights:
  - **Food and drink** = Σ `amount` of counted bill payments. Room charges count once, on the day charged; the folio payment that later settles them is not revenue.
  - **Room nights** = Σ `amount` of folio `night` lines with no reversal, by `nightDate`. A reversed night counts on no date; the reversal lines are not summed.
  - Tips (`Payment.tip`) are never revenue. **Tips** = Σ `tip` of counted bill payments, credited to `Bill.ownerId`. Folio payments carry no tip.
  - Voided bills have no payments, so they drop out on their own.
- **Money received** is a separate figure, for the drawer and the providers' statements: per method, Σ `amount`, Σ `tip` and the count of the days' payments on bills and folios, method `room` left out, overpayments apart; beside it, **charged to rooms** = Σ `amount` of counted `room` payments. For a closed day, money received plus its `room` payments equals its `DayMethodTotal` rows.
- **Expected cash** at day close = `openingFloat` + Σ cash `Payment.amount` + Σ cash `Payment.tip` (tips are in the drawer) for the day, on bills and folios alike, overpayments left out. The dashboard shows the same figure for an open day and the stored one for a closed day.
- **By owner and by section** take a bill's whole counted amount: its `ownerId`, and its table's section as it is now (removed ones under their names); a bill with no table is under "Tabs".
- **By station** shares each bill's counted amount among the lines of its `served` rounds by net (`unitPrice × quantity` less the line's applied item adjustment, at least 0): each line gets `floor(amount × net / Σ net)`, every line alike when Σ net is 0, and the santim left over go one each to the largest remainders, ties by line id. Bar plus kitchen is food and drink exactly. `domain/allocation.ts` (`allocate`) is the reference; the revenue report does it in SQL, and a test compares the two.
- **A late ticket** is one whose age since `approvedAt` is greater than `VenueSettings.lateTicketMinutes`.

## 7. Privacy

- Guest phone and ID numbers are stored in plain columns, readable only through front desk and admin contracts. Encrypting `Guest.idNumber` at the column level is cheap to add later if the client asks.
- GatewayCharge keeps only a masked phone. Payment provider payloads in GatewayEvent are stored with the phone redacted.
- Audit `before`/`after` pass through redaction (no password hashes, no ID numbers).

## 8. Not modelled yet

- Refunds (Q-03), deposits on room requests (Q-11), a shift roster (DEC-0035), multiple venues, staff tip payouts. The open questions are in [STATUS.md](../../STATUS.md).
