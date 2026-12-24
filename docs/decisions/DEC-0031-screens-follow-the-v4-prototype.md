---
id: DEC-0031
title: Screens follow the v4 prototype
status: accepted
date: 2026-12-24
decided-by: user (made v4 with the requirements at hand to give admin a managerial role; chose to leave its unplanned screens as placeholders, 2026-12-24)
epics: [EPIC-01, EPIC-02, EPIC-03, EPIC-04, EPIC-05, EPIC-06, EPIC-07, EPIC-08, EPIC-09]
answers: —
supersedes: [DEC-0029]
superseded-by: []
---

# DEC-0031 · Screens follow the v4 prototype

## Context

DEC-0029 made v3 the reference for screens. v3 gave admin every other role's working screens (taking orders, validating them, the bar and kitchen queues, the room board). The v4 prototype (`idea-board/v4/Inn-bar-restuarant.html`) was made from `idea-board/requirements.md` to correct that: staff do the work on their own screens, and admin oversees, assigns and sets things up. Its colours, type and sizes are v3's, so nothing in `@waldo/ui` changes.

v4 also has screens that no epic plans, and some of its rules differ from accepted decisions and specs.

## Decision

Screens follow the v4 prototype: its layouts, its navigation and what each role's screens are for. This replaces v3 as the reference; DEC-0030's dark theme stays, and so do the Flamingo name and v3's tokens in `@waldo/ui`.

- **Admin is managerial.** Admin's navigation has v4's four areas: Oversight, People, Money and Business setup. It does not list the screens other roles work on. The admin role still holds every permission, as the staff-access spec requires; this is about what admin is shown.
- **Unplanned screens are an optional later addition.** Shift roster, Tasks and notices, Expenses, Maintenance, Targets and My day are in the navigation and show the "This screen is being built" message. They are not in the first version and no epic waits for them.
- **Rules come from the decisions and specs.** Where v4 behaves differently, the decision or spec wins until a new DEC changes it.

## Options considered

| Option                                            | For                                                              | Against                                                                   |
| ------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------- |
| v4 for screens, specs for rules (chosen)          | The newest design, and the backend's specs and design stay valid | Some v4 controls are left out or work differently (below)                 |
| v4 for screens and rules                          | The app matches the prototype exactly                            | Reverses several accepted decisions at once, some of them about money     |
| Stay on v3                                        | Nothing to change                                                | Admin keeps the other roles' daily work                                   |
| Leave the unplanned screens out of the navigation | No dead ends in the menu                                         | The planned shape of the product is not visible, and the menu moves later |

## Consequences

- A v4 screen that an epic plans is built by that epic. Of admin's screens: Staff accounts and Activity log (EPIC-01, EPIC-07), Tables and floors and Menu and prices (EPIC-02), Orders and tickets and Daily cash-up (EPIC-03, EPIC-04), Reservations (EPIC-05), Room status and Rooms and rates (EPIC-06), Overview and Reports (EPIC-07), and stock (EPIC-09).
- Building an unplanned screen for real starts with an epic and a permission that opens it; until then it is only a page in `apps/web` (ARCH-007 §3).
- These v4 behaviours are **not** followed (Q-14 asks which should change):

| In v4                                                               | What applies                                                                  |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Reservations take a deposit and a minimum spend                     | DEC-0005: neither                                                             |
| An overlapping reservation can be saved anyway                      | The lounge-reservations spec refuses it                                       |
| Admin only views reservations                                       | The lounge-reservations spec lets admin create them too                       |
| Discounts and free items apply at once, at any size                 | The bill-payment spec: above admin's limit they wait for approval             |
| Waiters and bartenders void a round already sent                    | The bill-payment spec has only admin voiding a whole bill                     |
| Mobile money and Chapa are picked from a list and confirmed by hand | DEC-0010: a push charge confirmed by the provider                             |
| Each drawer is counted blind; admin signs it off or sends it back   | DEC-0009 and the day-close spec: one count per business day, with a note      |
| Guests pick their table from a list to call a waiter                | DEC-0012: a QR code per table                                                 |
| A menu item has one price, and only admin marks it unavailable      | The menu-catalog spec: serves with their own prices; more roles mark sold out |
| Stock is a count on the menu item, always on                        | EPIC-09: stock items and recipes behind the `stock` flag                      |
| New staff share one starting password                               | DEC-0011: a temporary password, changed at first sign-in                      |
