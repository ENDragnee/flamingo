---
id: DEC-0029
title: Screens follow the v3 prototype
status: superseded
date: 2026-12-20
decided-by: user (chose to re-theme `@waldo/ui` to v3, keeping the Flamingo name)
epics: [EPIC-01, EPIC-02, EPIC-03, EPIC-04, EPIC-05, EPIC-06, EPIC-07, EPIC-08, EPIC-09]
answers: —
supersedes: []
superseded-by: [DEC-0030, DEC-0031]
---

# DEC-0029 · Screens follow the v3 prototype

## Context

`@waldo/ui` was themed from the v2 prototype (`idea-board/v2/`): Flamingo pink, Atkinson Hyperlegible Next, a Yellowtail wordmark, light and dark. The v3 prototype (`idea-board/v3/Inn and Bar Desk.html`) joins the bar, kitchen and inn in one desk and has its own look: Figtree, a white and grey ground, square-ish corners and a colour for each role. Screens are about to be built, starting with sign-in (FEATURE-0102), so one reference has to win.

## Decision

Screens follow the v3 prototype: its tokens, type, layouts and role colours, through `@waldo/ui`. The product keeps the name Flamingo; v3's "Inn and Bar Desk" name, demo accounts and demo copy are not carried over. Where v3 and the requirements differ, the requirements win (for example the room states in the housekeeping spec of EPIC-06).

## Options considered

| Option                                   | For                                                                                        | Against                                     |
| ---------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------- |
| Re-theme to v3 (chosen)                  | The newest design, made for all three services; role colours help staff tell screens apart | The v2 theme work is replaced; no dark mode |
| v3 layouts with the v2 colours and fonts | No design-system change                                                                    | Screens would match neither prototype       |

## Consequences

- `packages/ui/src/styles/globals.css` holds the v3 tokens under the shadcn names, plus `role-*` colours (waiter, cashier, bar, kitchen, front desk, housekeeping, stock, admin). The app loads Figtree.
- Light only, as v3: the `light-dark()` colours and `data-theme` switch are gone.
- New screens take their layout from the matching v3 view and their copy from the specs.
