---
id: DEC-0027
title: The audit writer is generic, with transactional and buffered delivery
status: accepted
date: 2026-12-19
decided-by: user (chose core plus buffered from maya-flix's `@etm/audit`)
epics: [EPIC-01]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0027 · The audit writer is generic, with transactional and buffered delivery

## Context

EPIC-01/D5 asks for `audit(tx, entry)` written in the business transaction, into a table the database keeps append-only (DEC-0018). maya-flix's `@etm/audit` adds much more: buffered delivery, sensitive-read tracking, parent and root ancestry, and an archive that prunes old rows. Pruning cannot apply to an append-only table, and one venue has no need for read tracking or ancestry.

## Decision

`@waldo/audit` takes from maya-flix:

- the event shape, closed categories, outcomes and severities (`@waldo/audit/vocabulary`), with the app's actions and entity types as type parameters;
- redaction (secrets by default, plus the app's keys), the field diff, and `captureMutation`;
- **transactional** delivery (`inTransaction(tx, entry)`) for every change of state, and **buffered** delivery for high-volume security events (failed sign-ins, refused requests), written in batches after the response.

It leaves out sensitive-read tracking, ancestry, and archive and pruning. Flamingo's actions and entity types are in `@waldo/contracts`; the Prisma sinks are in `@waldo/db`.

## Options considered

| Option                      | For                                                                            | Against                                                |
| --------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------ |
| Core plus buffered (chosen) | Every change audited with its transaction; security events do not slow sign-in | A buffer to flush on serverless hosts                  |
| Core only                   | Smallest                                                                       | Every refusal adds a write to its request              |
| Full port                   | Most capable                                                                   | Pruning conflicts with DEC-0018; code nobody needs yet |

## Consequences

- On serverless hosts a buffered entry is written by `after()` once the response is sent; if the process stops first it is lost and `onDropped` is not called. Changes of state are never buffered.
- A full buffer drops the incoming entry and logs it.

## Source

ARCH-006 §7; `packages/audit/`, `packages/db/src/audit-store.ts`, `apps/web/src/server/audit.ts`.
