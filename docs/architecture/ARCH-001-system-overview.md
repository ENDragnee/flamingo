---
id: ARCH-001
title: System overview
status: draft
updated: 2026-12-22
---

# ARCH-001 · System overview

What Flamingo has to do, the system around it and where it can run. The repository layout is ARCH-002; the decisions behind the shape are DEC-0013 and DEC-0016.

## 1. Goals and constraints

| Need                                                                                       | Consequence                                                                                                                          |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| One venue: bar, lounge, kitchen and inn, with 7 staff roles on phones and tablets          | One deployable web app. A modular monolith, not services.                                                                            |
| Hosting not decided: a VPS, Ethiopian shared hosting (Yegara) or Vercel                    | No long-lived processes, no local file writes, all settings from env. Redis and the realtime transport sit behind adapters.          |
| Reuse modules from earlier projects (`etm/maya-flix`, `etm/core-platform`, `adika-candle`) | Same monorepo shape, tooling and package boundaries as maya-flix. Prisma 7 and Better Auth conventions come from adika-candle.       |
| A typed API client generated with hey-api                                                  | The HTTP API is described by OpenAPI, and the spec is generated from code (zod contracts).                                           |
| Money must be exact and auditable                                                          | Integer santim, Postgres transactions, append-only ledgers enforced by the database.                                                 |
| Screens update within 3 s, and two people can act on one record at once                    | A "something changed" signal followed by a refetch. Conditional writes, so the second action gets "This record was already handled". |

## 2. System context

```mermaid
flowchart LR
  subgraph Devices
    staff["Staff phones and tablets<br/>(waiter, bar, kitchen, cashier,<br/>front desk, housekeeping, admin)"]
    guest["Guests<br/>(public site, table QR)"]
  end

  subgraph Host["One deployable: apps/web (Next.js 16.5)"]
    rsc["Pages<br/>(React Server Components)"]
    api["/api/v1 (Hono, OpenAPI)"]
    authr["/api/auth (Better Auth)"]
    hooks["/api/webhooks, /api/cron"]
    core["@waldo/core<br/>(use cases and rules)"]
    rsc --> core
    api --> core
    hooks --> core
  end

  pg[("PostgreSQL 18")]
  redis[("Redis (optional)")]
  ably["Ably (or Redis SSE on a VPS)"]
  psp["Payment provider<br/>(Chapa or YaGout)"]
  cron["Scheduler<br/>(Vercel Cron, crontab, cPanel)"]

  staff -- "pages, hey-api client" --> Host
  guest -- "public pages, QR call" --> Host
  core --> pg
  core -.-> redis
  core -- "publish signal" --> ably
  ably -- "listen-only token" --> staff
  core -- "push charge, verify" --> psp
  psp -- webhook --> hooks
  cron -- "HTTPS + secret" --> hooks
```

## 3. Deployment matrix

|          | VPS                              | Shared hosting (Yegara)                                      | Vercel                                           |
| -------- | -------------------------------- | ------------------------------------------------------------ | ------------------------------------------------ |
| App      | `output: "standalone"` in Docker | standalone Node build                                        | native                                           |
| Postgres | container                        | managed (Neon, Supabase), latency from Ethiopia to be tested | Neon or Supabase pooled URL                      |
| Redis    | container                        | none, or Upstash                                             | Upstash                                          |
| Realtime | Ably, or `redis-sse`             | Ably                                                         | Ably                                             |
| Cron     | crontab + curl                   | cPanel cron + curl                                           | `vercel.json` crons (per-minute sweep needs Pro) |

Each host needs only a different `.env`. Nothing in `core` knows which host it is on. How to deploy to each, step by step, is [`docs/deploy.md`](../deploy.md): the Dockerfile and `deploy/docker-compose.yml` for a VPS, the uploaded standalone folder for shared hosting, and the Vercel project settings.
