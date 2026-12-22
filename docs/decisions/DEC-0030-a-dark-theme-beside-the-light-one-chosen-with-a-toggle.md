---
id: DEC-0030
title: A dark theme beside the light one, chosen with a toggle
status: accepted
date: 2026-12-21
decided-by: user (asked for a dark version of the current screens and a toggle between light and dark, 2026-12-21)
epics: [EPIC-01, EPIC-02, EPIC-03, EPIC-04, EPIC-05, EPIC-06, EPIC-07, EPIC-08, EPIC-09]
answers: —
supersedes: [DEC-0029]
superseded-by: []
---

# DEC-0030 · A dark theme beside the light one, chosen with a toggle

## Context

DEC-0029 made the screens follow the v3 prototype, which is light only, so its consequences dropped dark mode. Staff work the bar and lounge at night, where a white screen is glaring, and the user asked for a dark version of the current screens with a toggle. This supersedes only DEC-0029's "Light only" consequence; the rest of DEC-0029 stands.

## Decision

`@waldo/ui` has a dark theme beside v3's light one, with the same roles, tones and layouts. Each browser shows the theme last chosen with the toggle, or the device's setting until one is chosen.

## Options considered

| Option                                       | For                                                                 | Against                                                       |
| -------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------- |
| Toggle, device setting until chosen (chosen) | Right on first visit; one tap to change; no account or server state | The choice is per browser, not per person                     |
| Follow the device setting only               | Nothing to build in the screens                                     | Shared tablets cannot be switched without changing the device |
| Save the choice on the staff account         | Follows a person across devices                                     | Needs a backend change; sign-in has no account yet            |

## Consequences

- `packages/ui/src/styles/globals.css` holds dark values for every token under `[data-theme="dark"]`, and a `dark:` variant that follows the attribute. Strong colours are lifted so text in them reads on dark fills, and text on a strong fill uses `--on-tone`, never a fixed white. Every text pair meets WCAG AA.
- Screens use tokens, never fixed colours, so both themes stay right. The sign-in illustration has its own `--art-*` tokens.
- The app sets `data-theme` on `<html>` with an inline script before first paint and keeps the choice in `localStorage` (ARCH-007 §4). The toggle sits in the staff top bar and on the sign-in screen.
