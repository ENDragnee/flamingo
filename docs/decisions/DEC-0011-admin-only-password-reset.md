---
id: DEC-0011
title: Only an admin resets a staff password
status: accepted
date: 2026-12-08
decided-by: user (answers to the roadmap's open questions)
epics: [EPIC-01]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0011 · Only an admin resets a staff password

## Context

Staff sign in with email and password. A self-service reset needs outgoing email and a reset flow.

## Decision

There is no self-service reset. An admin sets a temporary password, and the staff member must change it at the next sign-in.

## Options considered

| Option               | For                                                      | Against                                     |
| -------------------- | -------------------------------------------------------- | ------------------------------------------- |
| Admin reset (chosen) | No email delivery to run; the admin knows who has access | The admin must be available                 |
| Email reset link     | Self-service                                             | Needs email sending and a public reset flow |

## Consequences

Better Auth's admin set-password call plus a `mustChangePassword` field (EPIC-01/D2).

## Source

Formerly OPEN-7; `openspec/changes/add-staff-access/specs/staff-access/spec.md`
