# Vision

Flamingo is software for one venue in Ethiopia that runs a bar, a lounge, a kitchen and a small inn. It replaces paper tickets and memory with one system that every member of staff uses from a phone or tablet.

The original brief is [`idea-board/requirements.md`](../idea-board/requirements.md), and the prototypes it grew from are in [`idea-board/`](../idea-board/). Requirements now live in OpenSpec ([`openspec/roadmap.md`](../openspec/roadmap.md)).

## Who uses it

Seven staff roles, one per account: admin, waiter, cashier, kitchen, bartender, front desk and housekeeping. Guests use the public site: the menu, a call-a-waiter button on each table's QR code, and booking requests.

## What it does

- **Floor service:** bills on tables and open tabs, rounds of items, guest calls (EPIC-02, EPIC-03).
- **Cash control:** a cashier approves every round before the bar or kitchen sees it (DEC-0003), and each business day ends with a cash-up (DEC-0009).
- **Stations:** the bar and the kitchen each see only their own tickets (DEC-0002).
- **Payments:** cash, card through a POS terminal, Telebirr and CBE Birr through a provider's push charge, and charge to room (DEC-0010, EPIC-04).
- **Lounge:** reservations for lounge sections and VIP tables (EPIC-05).
- **Inn:** rooms and rates, bookings, check-in and check-out, the guest folio, housekeeping (DEC-0001, EPIC-06).
- **Reporting:** a live view of today and reports over any period (EPIC-07).
- **Stock:** measured pours, recipes and automatic sold out, behind a flag (EPIC-09, Q-07).

## Principles

- **Money is exact and auditable.** Integer santim (DEC-0021), and ledgers nobody can edit (DEC-0018).
- **The server decides.** Every permission is checked in the use case, whatever starts it (DEC-0017).
- **Screens stay current.** Changes show on other screens within 3 seconds (DEC-0019), and two people acting on one record get a clear answer (DEC-0020).
- **Runs anywhere.** A VPS, Ethiopian shared hosting or Vercel, from one app (DEC-0013).
- **Phone first.** Waiter screens are checked at phone width, station screens at tablet width.
