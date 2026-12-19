# Architecture template

Create an architecture document with `pnpm docs:new arch "Title"`. It copies everything below the first `---` line. Architecture documents describe how the system is built now, and are corrected when the code changes; decisions that shaped them are DEC records, linked rather than restated.

- `status`: `draft` (not built yet), `current` (matches the code) or `outdated` (known to differ; say how at the top).
- `updated`: the date of the last change to its content.
- Number sections from 1, so others can cite `ARCH-NNN §n`.

---

id: ARCH-NNN
title: …
status: draft
updated: YYYY-MM-DD
---

# … · …

One paragraph: what this covers and what it does not.

## 1. …

## Decisions

The DEC records behind this design.

## Code

Where it lives: packages, folders and entry files.
