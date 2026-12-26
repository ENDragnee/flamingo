---
id: DEC-0040
title: Epic decisions are amended, not rewritten, and cross-cutting work is its own epic
status: accepted
date: 2026-12-26
decided-by: user ("do both", 2026-12-26, choosing amendment lines for in-epic changes and an epic for cross-cutting work)
epics: [EPIC-02, EPIC-03, EPIC-10]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0040 · Epic decisions are amended, not rewritten, and cross-cutting work is its own epic

## Context

During EPIC-02 and EPIC-03 the sessions building them rewrote `EPIC-NN/Dn` decisions in place as the build found gaps, so only git history showed what had been approved and what changed. The Redis work (DEC-0037 to DEC-0039) changed both epics and several ARCH documents but had no OpenSpec change, feature IDs or tasks, so `pnpm docs:next`, the board and `STATUS.md`'s epic table did not show it.

## Decision

Once an epic is picked up for build, the text of its `### Dn.` decisions is kept as approved. A change goes under the decision as an **Amendments** list, each item headed with its date and source (the DEC, the feature and the pull request) and saying what now holds; where they differ, the amendment holds. A change that reaches past the epic is a DEC first, and the amendment cites it. Work that changes more than one epic or the platform, and is bigger than one DEC, gets its own OpenSpec change with an `EPIC-NN`, feature groups and tracked tasks, even when it is built before it is written down; then its tasks are ticked as they are found done.

## Options considered

| Option                                                      | For                                                                                                  | Against                                                       |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Amendment lists and an epic for cross-cutting work (chosen) | The approved design and every change are readable in one place; all work shows in the tracking views | Designs grow; an amendment repeats what its DEC says in short |
| Rewrite `Dn` in place (before)                              | The design always reads as current                                                                   | What was approved, and why it changed, is only in git         |
| Supersede each changed `Dn` with a new DEC                  | One rule for all decisions                                                                           | A DEC for every clarification inside one epic                 |
| Record cross-cutting work only as DECs                      | No extra documents                                                                                   | Not in `docs:next`, the board or the epic table               |

## Consequences

- EPIC-02 and EPIC-03's designs are restored to their approved text (as of `ace3791`), with what the builds changed listed as amendments.
- The Redis work is EPIC-10, `add-redis-infrastructure`, with its tasks ticked.
- A clarification that changes nothing (a typo, a link) may still be edited in place.
