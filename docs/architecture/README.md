# Architecture

How Flamingo is built. Each document has an `ARCH-NNN` ID; cite a section as `ARCH-006 §8`. Status and dates are in each file's frontmatter and in [`../INDEX.md`](../INDEX.md). The decisions behind the design are in [`../decisions/`](../decisions/).

| ID       | Document                                                         | Covers                                                                                                 |
| -------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| ARCH-001 | [System overview](ARCH-001-system-overview.md)                   | Goals and constraints, system context, deployment matrix                                               |
| ARCH-002 | [Monorepo, layers and tooling](ARCH-002-monorepo-and-tooling.md) | Repository layout, package catalog, dependency rules, Turborepo, oxlint, oxfmt, syncpack, root scripts |
| ARCH-003 | [Domain modules](ARCH-003-domain-modules.md)                     | The modules in `packages/core` and how they call each other                                            |
| ARCH-004 | [API and request flows](ARCH-004-api-and-request-flows.md)       | Writes, reads, the API surface, the hey-api contract pipeline                                          |
| ARCH-005 | [Authorization](ARCH-005-authorization.md)                       | Modules, permissions, roles and rules, and where they are checked                                      |
| ARCH-006 | [Platform services](ARCH-006-platform-services.md)               | Database, auth, realtime, Redis, payments, jobs, audit, settings                                       |
| ARCH-007 | [The web app](ARCH-007-web-app.md)                               | Routes, features and shared code in `apps/web`                                                         |
| ARCH-008 | [Testing](ARCH-008-testing.md)                                   | Vitest, the per-worker test database, Playwright                                                       |
| ARCH-009 | [Data model](ARCH-009-data-model.md)                             | Conventions, entities, state machines, where each rule is enforced                                     |
| ARCH-010 | [Project board](ARCH-010-project-board.md)                       | `pnpm board`: where its data comes from, its states and faults, its code                               |

New documents come from `pnpm docs:new arch "Title"`; the template is [`../templates/ARCHITECTURE.md`](../templates/ARCHITECTURE.md). Open questions about the design are in [`STATUS.md`](../../STATUS.md).
