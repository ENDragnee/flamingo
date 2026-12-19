# Flamingo — System Requirements (v1 draft)

> **Superseded for tracking.** This is the original brief. The source of truth is now OpenSpec:
> epics in `openspec/roadmap.md`, requirements in `openspec/changes/*/specs/`, decisions in
> `docs/decisions/`, open questions in `STATUS.md`. Change them there, not here. The OPEN items below
> now carry their DEC or Q IDs.

Flamingo is a bar, lounge and inn. This system runs service on the floor (bar, lounge, restaurant
tables), the kitchen and bar stations, the cashier, and the guest rooms.

- **Base:** the v0 prototype in `idea-board/v0/` (a restaurant ordering demo). Its order flow,
  roles and admin tools carry over unless this document says otherwise.
- **Status:** draft, written 2026-12-08. Items marked **OPEN** need a decision before they are built.
- **Currency:** ETB. **Stack:** Next.js 16, React 19, Tailwind 4 (this repo).

---

## 1. Scope

### In v1

| Area | What it covers |
| --- | --- |
| Floor service | Tables, waiter assignment, orders in rounds, customer calls |
| Stations | Separate **bar** and **kitchen** queues; one order splits into a ticket for each |
| Cashier | Approves every round before it reaches a station; takes and records payments |
| Bills | Bills belong to a **table**, an **open tab**, or a **room**; split, discount, tip |
| Lounge | Reservations for lounge sections and VIP tables |
| Inn | Room bookings, check-in and check-out, charge to room, housekeeping status |
| Admin | Staff, menu, tables, sections, rooms and rates, reports, voids |
| Public site | Menu, call a waiter, (see **DEC-0006**) booking and reservation requests |

### Not in v1

- Happy hour or time-based pricing
- Inventory and stock counts
- Online card payment or a live payment-gateway connection (payments are recorded, not processed)
- Loyalty programme, multiple branches

---

## 2. Roles

Each staff account has exactly one role. The server enforces every permission below.

| Role | New? | Main screens | Can do |
| --- | --- | --- | --- |
| **Admin** | v0 | Dashboard, staff, menu, tables and sections, rooms and rates, all orders, reports | Everything; void bills; approve large discounts |
| **Waiter** | v0 | My tables, tabs, customer calls, lounge bookings for today | Open bills, add rounds, send to cashier, mark served, take payment, split bills, charge to room |
| **Cashier** | v0 | Approval queue, payments, open tabs | Approve or reject rounds, take payment, apply discounts up to the limit |
| **Kitchen** | v0 | Kitchen queue | Mark kitchen tickets ready |
| **Bartender** | new | Bar queue, bar-counter tabs | Mark bar tickets ready; open tabs and add rounds at the bar counter (same as a waiter) |
| **Front desk** | new | Room board, bookings, check-in/out, guest bills (folios), lounge reservations | Make and change bookings, check guests in and out, take room payments, manage lounge reservations |
| **Housekeeping** | new | Room status board | Move rooms through cleaning states; mark a room out of order |

---

## 3. Core concepts

| Concept | Meaning |
| --- | --- |
| **Bill** | Collects everything one party orders. Owned by exactly one **source**: a table, a tab, or a room. Called "order" in v0. |
| **Round** | One batch of items sent together. Called "batch" in v0. A bill has one or more rounds. |
| **Ticket** | The part of an approved round that goes to one station. A round with food and drinks makes one kitchen ticket and one bar ticket. |
| **Station** | `bar` or `kitchen`. Every menu item belongs to one station. |
| **Tab** | A bill not tied to a table, opened under a guest name (for example at the bar counter or standing in the lounge). |
| **Section** | A named area: Bar, Lounge, Terrace, VIP, Restaurant. Tables belong to a section. |
| **Folio** | A guest room's running account: night charges, items charged to the room, and payments. |

---

## 4. Floor service flow

### 4.1 Round lifecycle

The cashier check from v0 stays for **every** round, food and drinks alike.

```mermaid
stateDiagram-v2
  [*] --> draft: waiter adds items
  draft --> pending: send to cashier
  pending --> rejected: cashier rejects (reason)
  rejected --> draft: waiter edits
  pending --> approved: cashier approves
  approved --> [*]: split into station tickets
```

Reject reasons (from v0): item unavailable, wrong table, needs clarification. The waiter is
notified with the reason.

### 4.2 Ticket lifecycle

On approval the round splits by station. Each ticket gets its own number (`K-101`, `B-101`).

```mermaid
stateDiagram-v2
  [*] --> preparing
  preparing --> ready: station marks ready, waiter notified
  ready --> served: waiter marks served
```

- A round is **served** when all of its tickets are served.
- If a round has only drinks, only a bar ticket is made.
- Bar-counter rounds: the bartender who opened the tab can mark the ticket ready and served in one step.

### 4.3 Requirements

| ID | Requirement |
| --- | --- |
| FL-1 | A waiter can open bills only on tables assigned to them or on unassigned tables (v0 rule). |
| FL-2 | A table has at most one open bill. |
| FL-3 | Waiters and bartenders can open a **tab** under a guest name. A tab can later be moved to a table. |
| FL-4 | Sold-out items cannot be added. Admin can mark items sold out or available at any time. |
| FL-5 | Guests call a waiter from the public menu by picking their table; the call goes to the table's assigned waiter, or to all waiters if no one is assigned. |
| FL-6 | Waiters see notifications for: round rejected, ticket ready, customer call. |
| FL-7 | Every screen updates within a few seconds of a change made on another device (no manual reload). |

---

## 5. Payment and bills

### 5.1 Closing a bill

| ID | Requirement |
| --- | --- |
| PY-1 | Payment is allowed once every round on the bill is served (v0 rule). |
| PY-2 | Payment methods: Cash, Card, Telebirr, CBE Birr, **Charge to room**. |
| PY-3 | **Split bill:** split by item (each part gets chosen items) or evenly into *n* parts. Each part is paid separately; the bill closes when all parts are paid. |
| PY-4 | **Discount:** percentage or fixed amount, on the whole bill or one item. A reason is required. Waiters and cashiers can apply up to a limit set by admin; above it needs admin approval. |
| PY-5 | **Comp:** an item marked free, with a reason. Same approval rule as discounts. |
| PY-6 | **Tip:** recorded on each payment and credited to the bill's waiter. Shown in reports, not added to revenue. |
| PY-7 | Paying a table bill frees the table. |
| PY-8 | Admin can void an open bill with a reason. Voids, discounts, comps and rejections go to an audit log (who, when, reason). |

### 5.2 Charge to room

| ID | Requirement |
| --- | --- |
| CR-1 | "Charge to room" lists only rooms with a guest currently checked in. |
| CR-2 | Staff must confirm the room number **and** the guest surname before posting. |
| CR-3 | The bill total (after discounts, plus any tip) posts to the room's folio as one line, linked back to the bill. The bill then counts as paid. |
| CR-4 | A split part can be charged to a room while other parts are paid another way. |

---

## 6. Lounge reservations

| ID | Requirement |
| --- | --- |
| LR-1 | Reservations are for a **section** or a specific **table** (including VIP tables), with date, start time, party size, guest name and phone. |
| LR-2 | Front desk, admin and waiters can create and edit reservations. |
| LR-3 | The system warns about double-booking the same table for overlapping times. |
| LR-4 | Waiters see today's reservations for their tables. |
| LR-5 | **DEC-0005:** do reservations need a deposit and/or a minimum spend? If yes, the deposit is recorded as a payment and credited against the bill. |

```mermaid
stateDiagram-v2
  [*] --> booked
  booked --> seated: guest arrives, opens bill on the table
  booked --> cancelled
  booked --> no_show: not seated after grace period
  seated --> completed: bill paid
```

---

## 7. Inn

### 7.1 Rooms and rates

| ID | Requirement |
| --- | --- |
| RM-1 | Admin manages room types (name, capacity, nightly rate) and rooms (number, type). |
| RM-2 | Each room has a housekeeping status: `ready`, `occupied`, `dirty`, `cleaning`, `out_of_order`. |

### 7.2 Bookings and stays

```mermaid
stateDiagram-v2
  [*] --> booked
  booked --> checked_in: front desk checks in
  booked --> cancelled
  booked --> no_show
  checked_in --> checked_out: balance is zero
```

| ID | Requirement |
| --- | --- |
| BK-1 | A booking has guest name, phone, ID/passport number (stored, shown only to front desk and admin), room type or room, check-in and check-out dates, number of guests. |
| BK-2 | The system blocks booking a room for dates it is already booked or out of order. |
| BK-3 | A room can be assigned at booking time or at check-in. Check-in requires the room to be `ready`. |
| BK-4 | Check-in opens the room's **folio** and sets the room to `occupied`. |
| BK-5 | Each night adds the room rate to the folio (posted at check-in for the first night and daily after). |
| BK-6 | The folio shows night charges, charged-to-room bills (each linked to its bill), and payments. |
| BK-7 | Check-out requires the folio balance to be zero. Front desk takes payment with the PY-2 methods (minus "Charge to room"). |
| BK-8 | Check-out sets the room to `dirty`. |
| BK-9 | Front desk can extend a stay or move a guest to another room; the folio moves with the guest. |

### 7.3 Housekeeping

```mermaid
stateDiagram-v2
  dirty --> cleaning: housekeeping starts
  cleaning --> ready: housekeeping finishes
  ready --> occupied: check-in
  occupied --> dirty: check-out
  ready --> out_of_order
  dirty --> out_of_order
  out_of_order --> dirty: fixed
```

| ID | Requirement |
| --- | --- |
| HK-1 | Housekeeping sees a board of all rooms by status, with today's arrivals highlighted. |
| HK-2 | Front desk sees the same board and cannot check a guest into a room that is not `ready`. |
| HK-3 | Marking a room `out_of_order` needs a note; admin and front desk see it. |

---

## 8. Admin

Carried over from v0: dashboard, staff (add, deactivate), menu (add, price, sold out, delete only
if never ordered), tables and waiter assignment ("share evenly"), all orders with void, reports.

Additions:

| ID | Requirement |
| --- | --- |
| AD-1 | Menu items have a **station** (bar or kitchen). |
| AD-2 | Manage **sections** and which tables belong to each. |
| AD-3 | Manage room types, rooms and rates (RM-1). |
| AD-4 | Set the discount limit for waiters and cashiers (PY-4). |
| AD-5 | Dashboard adds: rooms occupied of total, arrivals and departures today, lounge reservations today, open tabs. |
| AD-6 | Reports: revenue by payment method, by waiter, by station (bar vs kitchen), by section; room revenue; tips by waiter; discounts and comps with reasons; voids. Filter by date range. |
| AD-7 | Audit log view (PY-8). |

---

## 9. Public site

| ID | Requirement |
| --- | --- |
| PB-1 | Public menu by category, sold-out items marked (v0). |
| PB-2 | "Call waiter" with table picker (v0). |
| PB-3 | Flamingo landing content: bar, lounge, rooms, location, hours, contact. |
| PB-4 | **DEC-0006:** can guests book a room or reserve a lounge table online? Options: (a) no, phone only; (b) a request form that front desk confirms; (c) instant booking. |

---

## 10. Non-functional

| ID | Requirement |
| --- | --- |
| NF-1 | Real login with hashed passwords; sessions expire; roles enforced on the server for every action. |
| NF-2 | Live updates across devices (FL-7). |
| NF-3 | Waiter screens work on phones; station screens work on tablets; admin and front desk on desktop. |
| NF-4 | Guest ID numbers and phone numbers visible only to front desk and admin. |
| NF-5 | All money stored as integer santim (1 ETB = 100 santim), never floats. |
| NF-6 | Every change to money (payment, discount, comp, void, folio post) is recorded in the audit log and cannot be edited, only reversed by a new entry. |

---

## 11. Open questions

| ID | Question |
| --- | --- |
| DEC-0005 | Lounge reservations: deposit and/or minimum spend? |
| DEC-0006 | Online booking and reservations from the public site: none, request form, or instant? |
| DEC-0007 | Room rates: one rate per room type, or different weekend/season rates? |
| DEC-0008 | Can a tab stay open across days (for example a regular's tab), or must all tabs close at end of day? |
| DEC-0009 | Is there an end-of-day cash-up (cashier counts the drawer against recorded cash payments)? |
| DEC-0010 | Should Telebirr/CBE Birr payments store a transaction reference number? |
