# Decision template

Create a decision with `pnpm docs:new dec "The decision, stated as a fact"`. It copies everything below the first `---` line, gives it the next free number and today's date. Fill it in, then run `pnpm docs:index`.

- One decision per file. Once a decision is accepted, it is not rewritten. A later decision supersedes it: the new one lists it in `supersedes`, and the old one gets `status: superseded` and the new ID in `superseded-by`.
- `status`: `proposed` (written, waiting on the user), `accepted`, `superseded` or `rejected`.
- `decided-by`: `user`, or `proposed by Claude, accepted by the user (PR #n)`.
- `epics`: the epics whose design depends on it, such as `[EPIC-01, EPIC-04]`.
- `answers`: the open question (`Q-NN`) it settles, if any. Delete that row from `STATUS.md`.
- Link the source (a design section, a spec, a PR) rather than restating it.

---

id: DEC-NNNN
title: …
status: accepted
date: YYYY-MM-DD
decided-by: user
epics: []
answers: —
supersedes: []
superseded-by: []
---

# … · …

## Context

The forces and constraints, in a few sentences.

## Decision

We will … (one or two sentences).

## Options considered

| Option     | For | Against |
| ---------- | --- | ------- |
| A (chosen) | …   | …       |
| B          | …   | …       |

## Consequences

What this makes possible, what it rules out, and what must now be true.
