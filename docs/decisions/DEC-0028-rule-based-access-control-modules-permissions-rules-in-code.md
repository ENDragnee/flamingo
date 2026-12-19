---
id: DEC-0028
title: Rule-based access control: modules, permissions, rules in code; roles in the database
status: accepted
date: 2026-12-19
decided-by: user, plan approved 2026-12-19 (asked for rule-based access control built from permissions, roles and modules; chose database roles with the 7 seeded, one role per account, modules switched by admin through feature flags, no per-user overrides)
epics: [EPIC-01]
answers: —
supersedes: [DEC-0025]
superseded-by: []
---

# DEC-0028 · Rule-based access control: modules, permissions, rules in code; roles in the database

## Context

DEC-0025 made authorization an in-process engine over typed policies, with role grants in code (`ROLE_GRANTS`), so any change to what a role may do needs a deploy. The venue wants admin to adjust roles without a deploy, to add roles beyond the 7, and to switch whole parts of the system on and off. Some refusals depend on facts, not only on the role: the record (whose table, which station), the request (an amount over a limit) and the account (a password that must be changed). Flamingo may run on shared hosting or Vercel (DEC-0013), so no policy server can run beside the app, and several app instances may serve requests at once.

## Decision

Access is decided in the app's own process by `@waldo/authz`, from three concepts and a set of rules:

- **Module**: a part of the system (`service`, `inn`, `stock`, …), declared in code. A switchable module names a feature flag, and it is enabled for a principal when that flag is on for them. Flags come from `@waldo/feature-flags` (DEC-0026): stored in the database, with `FEATURE_FLAGS` in env as the defaults, switched by admin, and able to target roles, users and time windows. Required modules (`staff`, `settings`, …) name no flag and cannot be switched off. A permission in a module that is not enabled is refused to everyone, admin included.
- **Permission**: one operation, keyed `module.resource.action` (`service.round.approve`), declared in code with its name, optional screen and optional scopes (`service.ticket.advance` has scopes `bar` and `kitchen`).
- **Role**: a named set of permissions (each with an optional scope), stored in the database. The 7 staff roles are seeded as system roles: they cannot be deleted, and the `admin` role holds every permission and cannot be edited. Admin creates, edits and deletes other roles; every change is audited. Each account has exactly one role.
- **Rules**: typed conditions in code over the principal, the resource, the permission and the request context (time, amounts, settings). An allow rule grants a permission by attribute (a staff member may change their own password); a deny rule refuses one (not your table; amount above the limit). Rules never come from the database; the numbers they compare against (limits) are settings.

A request is allowed only when the permission exists, its module is enabled, the role grants it (in scope) or an allow rule does, and no deny rule matches. Deny wins, the default is deny, and a rule that throws fails closed. Each decision names its reason and the rule that decided it.

The guard reports each refusal through its `onDenied` callback, which Flamingo writes to the audit log (`@waldo/audit`, DEC-0027).

The session lookup also loads the account's role with its permissions and the flags on for that account, on every request, so a role or module change applies to the next request on every instance with no cache to invalidate. Domain invariants (a business day cannot close with open bills) stay in the domain, not in rules.

DEC-0017 still holds: each use case checks before it reads input. The one map it names is now the permission catalog with the role tables.

## Options considered

| Option                                                        | For                                                                               | Against                                                                                  |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Roles in the database, permissions and rules in code (chosen) | Admin changes roles without a deploy; permissions and rules stay typed and tested | Two more queries per request; grants are data, so a seed and a lock-out guard are needed |
| Fixed roles in code, grants in the database                   | No role table                                                                     | The venue cannot add a role for a person who covers two jobs                             |
| Everything in code (DEC-0025, restructured)                   | Every change reviewed and tested; no per-request load                             | Every change to a role is a deploy                                                       |
| Rules in the database too (a policy language)                 | Rules change without a deploy                                                     | A rule language to build, check and secure; rules depend on code (attributes) anyway     |

## Consequences

- `ROLE_GRANTS` becomes the seed for the 7 system roles. The `StaffRole` enum goes; `User.role` holds a role key that references `Role`.
- Derived roles go: attribute rules cover "owner of this record".
- `can()` and `screensFor()` take a principal (with its loaded grants), not a role name.
- Lock-out guard: the `admin` role is fixed, and the last active admin cannot be deactivated or moved to another role.
- A permission key that the database names but the code no longer declares is ignored and logged.
- The engine stays a pure function of its inputs, so tests build principals and module sets without a database.

## Source

ARCH-005; EPIC-01 (FEATURE-0103, FEATURE-0109).
