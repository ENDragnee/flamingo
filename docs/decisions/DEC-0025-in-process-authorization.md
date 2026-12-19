---
id: DEC-0025
title: Authorization runs in-process from typed policies, with no policy sidecar
status: superseded
date: 2026-12-19
decided-by: user (asked for a standard authentication and authorization handler that needs no sidecars)
epics: [EPIC-01]
answers: —
supersedes: []
superseded-by: [DEC-0028]
---

# DEC-0025 · Authorization runs in-process from typed policies, with no policy sidecar

## Context

maya-flix authorizes through Cerbos, a policy server that runs beside the API and answers over gRPC. Flamingo may be hosted on shared hosting or Vercel, where a second process cannot run (DEC-0013), and every entry point (API routes, pages, webhooks, cron) must run the same check (DEC-0017). The packages are meant for reuse (DEC-0023).

## Decision

Authorization is a library, `@waldo/authz`, evaluated in the app's own process:

- **Policies** are typed TypeScript, one per resource kind, with rules of roles, actions and an optional condition. Derived roles (such as "owner of this bill") cover record rules.
- **Decisions** are default-deny and deny-overrides. A condition that throws fails closed. Every decision names its reason and the rule that decided it.
- **One guard** (`createGuard`) authenticates from the request headers through a function the app supplies, then authorizes. `@waldo/auth` supplies the Better Auth function, which reads the session from Postgres on every call.

Flamingo's capability catalog and role grants (`@waldo/capabilities`) compile into these policies.

## Options considered

| Option                               | For                                                                                     | Against                                                                |
| ------------------------------------ | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| In-process typed policies (chosen)   | Runs on every host; no network hop; policies type-checked and unit-tested with the code | Policies change with a deploy, not at runtime                          |
| Cerbos sidecar (as maya-flix)        | Policy language and tooling; policies change without a deploy                           | A second process that shared hosting and Vercel cannot run             |
| Cerbos embedded (WebAssembly bundle) | Cerbos policies without a server                                                        | A policy build step and bundle to ship; heavy for 7 roles              |
| `can()` checks only, no engine       | Smallest                                                                                | Record rules scattered through code with no shared deny or explanation |

## Consequences

- Policies live in code. A change to who may do what is a reviewed code change with tests.
- The engine's interface (principal, resource, action, decision) mirrors Cerbos's, so a later move to embedded Cerbos would change the engine, not its callers.
- Record rules can be added to a kind's policy by the core module that owns the record, through `createCapabilityAuthorizer({ extraRules })`.

## Source

ARCH-005; `packages/authz/`, `packages/capabilities/src/policies.ts`, `apps/web/src/server/auth.ts`.
