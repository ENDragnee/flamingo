# Design

## Context

- The app is Next.js 16.5 with React 19.3 and Tailwind 4, inside a pnpm + Turborepo monorepo (`apps/web` plus `@waldo/*` packages; see ARCH-002). Linting is oxlint, formatting oxfmt with double quotes. `next.config.ts` turns on `cacheComponents`, `partialPrefetching` and the React Compiler. With Cache Components, any read of `cookies()` must sit inside a `<Suspense>` boundary or a `use cache: private` scope. In Next 16, Middleware is now called **Proxy** (`apps/web/src/proxy.ts`) and is meant for quick redirect checks only.
- No database, sign-in or server code exists yet. `src/app/page.tsx` is still the starter page.
- **Hosting is not decided** and depends on what the client pays for: a VPS, Ethiopian shared hosting (for example Yegara), or Vercel with managed services. This design has to work on all three. That means no long-lived server connections, nothing written to the local filesystem, and all settings from environment variables.
- The requirements are in `specs/staff-access`, `specs/audit-log` and `specs/live-updates`. Two of them shape the technical choices most: deactivation must end sessions immediately, and screens must update within 3 seconds.

## Goals / Non-Goals

**Goals:**
- Provide sign-in, roles and the authorization pattern that all later epics reuse: every Server Action and Route Handler checks the role through one Data Access Layer.
- Provide an audit log that the database itself keeps append-only.
- Provide a live-update channel that works the same on a VPS, shared hosting or Vercel.
- Provide a conflict-safe way to write data that later epics copy (for example a cashier approving a round).

**Non-Goals:**
- Self-service password reset, email sending, two-factor login, signing in with Google or other outside accounts.
- Any business data model (menu, bills, rooms). Those belong to later epics.
- Offline use of the app. The offline notice and catch-up on reconnect are the only offline behavior.

## Decisions

### D1. PostgreSQL with Prisma 7

Recorded as [DEC-0014](../../../docs/decisions/DEC-0014-postgresql-with-prisma-7.md), which reaches past this epic. The detail below is how epic 1 applies it.

PostgreSQL gives safe transactions for money, row locks for conflicts, and database triggers for an append-only audit log. Prisma 7 (`prisma-client` generator, `@prisma/adapter-pg`, no Rust query engine) holds the schema in `packages/db/prisma/schema/`, produces SQL migrations that can be reviewed, and has an adapter for Better Auth. Rules Prisma cannot express (partial unique indexes, exclusion constraints, triggers) are added by hand to migrations created with `--create-only`. The data model is ARCH-009.
- **Connection per host:** a normal Postgres connection on a VPS. On Vercel, a managed Postgres (Neon or Supabase) through its connection pooler, with the same driver and only a different `DATABASE_URL`.
- **Changed 2026-12-15:** this decision was Drizzle. The user chose Prisma, which their other projects use; Prisma 7 removed the engine binary that was the main objection.
- **Alternatives:**
  - Drizzle: lighter, and used by the maya-flix `db` package that other modules come from, but the user chose Prisma for this project. Only `@waldo/db` and `@waldo/auth` change because of it.
  - SQLite: weak when many devices write at once, and has no triggers-plus-roles setup for an append-only log.

### D2. Better Auth for sign-in, sessions and staff accounts

Recorded as [DEC-0015](../../../docs/decisions/DEC-0015-better-auth.md), which reaches past this epic. The detail below is how epic 1 applies it.

Chosen by the user. These Better Auth settings meet the spec:

| Spec need | Better Auth setting |
| --- | --- |
| Email and password only, no public sign-up | `emailAndPassword` turned on with `disableSignUp`. The staff use cases create accounts. |
| Passwords stored as salted hashes | Better Auth's default hashing (scrypt) |
| Session ends 12 hours after sign-in | `session.expiresIn = 12h` with session refresh turned off, so the 12 hours never extend |
| Deactivation ends access immediately | Sessions live in the database. Deactivate = the admin plugin's **ban** column, set in the same transaction that deletes that person's sessions. The cookie cache is turned off so a revoked session fails on the next request. |
| One role per account | `User.role` references one `Role` (D10). The admin plugin's own roles are not used. |
| Same error message for a deactivated account | Set the admin plugin's banned-user message to "Email or password is incorrect". |
| Admin-set temporary password | The staff use cases store a hash from `hashPassword`, plus an extra user field `mustChangePassword` |

- **Alternative:** our own code following the Next.js authentication guide. It is smaller, but the session table, revocation, rate limiting and admin calls would all be ours to write and maintain.
- **Caveat:** these setting names are from Better Auth 1.7. Task 2.1 checks each one against the installed version before relying on it.
- **Checked against 1.7.31 (task 2.1):** `emailAndPassword.disableSignUp`, `session.expiresIn`, `session.disableSessionRefresh`, `session.cookieCache.enabled`, `advanced.database.generateId` (a function), and the admin plugin's `ac`, `roles`, `adminRoles`, `defaultRole` and `bannedUserMessage` all exist under those names. Differences from the plan:
  - `bannedUserMessage` changes only the message: a banned sign-in still answers 403 `BANNED_USER`, unlike a wrong password's 401 `INVALID_EMAIL_OR_PASSWORD`. `@waldo/auth` adds a plugin that gives a banned account the exact wrong-password response (ARCH-006 §2). The sign-in page shows "Email or password is incorrect" for that response.
  - Custom rate-limit storage is one atomic `consume(key, rule)`, not `get`/`set`.
  - `secondaryStorage` moves sessions out of Postgres when set, so it is not used; Redis would serve rate limits through `consume`.
  - Ids: `generateId` returns UUID v7 from `@waldo/shared`, since the `"uuid"` option makes version 4 ids.
- **Roles outside the plugin (task 3.1, 1.7.31):** the admin plugin only partly works with roles it does not know, so account management does not go through it.
  - With its `roles` option set, creating an account with a role not listed there is refused. Without the option, any role string is stored. Flamingo leaves it out.
  - `auth.api.createUser` works server-side without a session. Set role, ban and set password need the caller's session and check the plugin's own role list, so the holder of a role that admin created is always refused, whatever permissions it has.
  - The staff use cases (FEATURE-0104) therefore check the permission through our guard and write the account, its sessions and its password hash with Prisma. That also puts the audit entry in the same transaction (DEC-0018), which the plugin's calls cannot do.
  - The browser cannot reach any admin endpoint: `disabledPaths` lists them all, so they answer 404, to admin too.
  - `/change-password` does not know about `mustChangePassword`. `@waldo/auth` refuses keeping the same password and calls `onPasswordChanged`, where the app clears the field.

### D3. Authorization through one Data Access Layer

Recorded as [DEC-0017](../../../docs/decisions/DEC-0017-authorization-in-use-cases.md), which reaches past this epic. The detail below is how epic 1 applies it.

`apps/web/src/server/staff.ts` holds three functions. They are in the app because they use Next's headers, redirects and cache, which packages do not import:
- `getStaff()`: reads the session and the user once, wrapped in `use cache: private` so the session lookup isn't repeated during one page render.
- `requireStaff()`: redirects to sign-in when there is no valid session, and to the change-password screen when `mustChangePassword` is set.
- `requirePermission(key)`: refuses the request when the signed-in staff member may not use that permission (D10).

Rules:
- Domain writes go through the `/api/v1` Hono API, not Server Actions (see ARCH-004). Every use case in `@waldo/core` checks the actor's capability before it reads input, so pages, API routes, webhooks and cron cannot skip the check.
- API requests read the session from the database on every call. That is what we want: the deactivation check is always current.
- One package, `@waldo/capabilities` (modules and permissions), with the role tables (D10), decides each staff member's actions and screens. Navigation and server checks both read from it, so they can't disagree.
- `apps/web/src/proxy.ts` does only a quick redirect to `/sign-in` when there is no session cookie. It is never trusted as the real check.

### D4. Route layout by role
- Staff screens live under `src/app/(staff)/` with one folder per role area.
- The staff layout reads the user inside `<Suspense>`, following the Cache Components rule, and draws the navigation from the permission map.
- The public site (epic 8) lives under `src/app/(public)/`.
- After sign-in, each role lands on the first screen its permissions open. For example, kitchen staff land on `/station/kitchen`. The browser goes to `/start`, where the server picks it, because roles are in the database.

### D5. Audit log enforced by the database

Recorded as [DEC-0018](../../../docs/decisions/DEC-0018-append-only-ledgers-in-the-database.md), which reaches past this epic. The detail below is how epic 1 applies it.

- `audit_entry` table columns: id, at, actor_id, action, entity_type, entity_id, before (jsonb), after (jsonb), reason.
- The app's database user may only **insert** into this table. A trigger also raises an error on any UPDATE or DELETE, so the rule holds even if someone uses an admin database connection by mistake.
- `audit()` takes the current transaction, so an action and its audit entry are saved together or not at all.
- Failed sign-ins are logged through a Better Auth after-sign-in hook. Only the email is stored, never the password typed.

### D6. Live updates: a "something changed" signal sent through Ably

Recorded as [DEC-0019](../../../docs/decisions/DEC-0019-live-updates-as-signals-over-ably.md), which reaches past this epic. The detail below is how epic 1 applies it.

- After a write, the server sends a small message on a topic. The message says only what kind of record changed and its id, for example `{ type: "round", id }`. It never carries the data itself.
- Screens that are listening refetch through the normal server path (`router.refresh()` or a Server Action), so permission checks still apply to everything they see.
- Topics are per area, for example `staff`, `cashier`, `kitchen`, `bar`, `frontdesk`.
- A Route Handler gives each browser an Ably token that may **only listen**, and only to the topics its role may see. Browsers never send messages; only the server does.
- **Why Ably works everywhere:** shared hosting and Vercel cannot reliably keep long-lived connections open from the app. Ably keeps those connections itself, so the same code runs on all three hosts.
- **Reconnect requirement:** the browser watches the Ably connection state. While disconnected it shows the offline notice. On reconnect it refetches once, which also catches any messages missed during the outage.
- **Interface:** all of this sits behind a small `realtime` interface with a `publish` side and a `subscribe` side.
- **Alternatives:**
  - Server-sent events from the app with Postgres notify/listen: no outside service, but it only works on a VPS. It can be added later behind the same interface if the client picks a VPS.
  - Polling every 3 seconds: works anywhere, but it sends constant requests from every phone and tablet and is wasteful on mobile data.
  - Pusher: equivalent to Ably. Ably was chosen for its connection-state events and token scoping.

### D7. Conflicting actions: conditional writes

Recorded as [DEC-0020](../../../docs/decisions/DEC-0020-conditional-writes.md), which reaches past this epic. The detail below is how epic 1 applies it.

- State changes use a conditional update inside a transaction, for example "update … set status = 'approved' where id = $1 and status = 'pending'". If no row changed, someone else got there first, and the action returns "This record was already handled".
- Edits to a whole record (staff details, and later menu items) carry a `version` number and use the same check.
- Epic 1 only provides the helper and uses it in staff management. Later epics reuse it.

### D8. Settings checked at start-up
- One `env.ts` file checks every required setting when the app starts: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `ABLY_API_KEY`.
- A missing or malformed setting stops the app from starting, rather than failing later at runtime.
- Nothing reads `process.env` anywhere else.

### D9. Tests
- **Vitest** runs against a real Postgres (Docker Compose locally, a service container in CI). It covers the DAL, the permission map, the audit triggers and the conflict helper.
- **Playwright** covers the sign-in flows, the role navigation, and the waiter screens at phone width.
- **Ably** is replaced in tests by an in-memory version of the `realtime` interface.

### D10. Rule-based access: modules, permissions, roles and rules

Recorded as [DEC-0028](../../../docs/decisions/DEC-0028-rule-based-access-control-modules-permissions-rules-in-code.md), which supersedes DEC-0025. The detail below is how epic 1 applies it.

- Modules are the ARCH-003 core modules. `staff`, `settings`, `menu`, `venue`, `service` and `billing` are required; `lounge`, `inn`, `stock`, `requests` and `reporting` each name a flag in `FEATURE_FLAGS` and are switched in the feature-flag admin.
- Permissions are keyed `module.resource.action` (`service.round.approve`); `service.ticket.advance` has scopes `bar` and `kitchen`.
- `Role` and `RolePermission` hold the roles; the 7 system roles are seeded from `SYSTEM_ROLES`. `User.role` holds a role key.
- The session authenticator loads the role and its permissions on every request; flags are evaluated per user and role and carried on the principal, so a change applies on the next request on every instance.
- Rules in this epic: the forced password change (3.9), the last active admin (4.4, 4.5) and one's own account (4.5). Later epics add theirs in `core/<module>/domain/access-rules.ts`.
- The guard's `onDenied` writes `auth.denied` with the permission key, module, reason and rule.

## Risks / Trade-offs

- **[Ably is an outside dependency that bills by usage]** → The free tier is likely enough for one venue, and it sits behind the `realtime` interface. Check its current limits before launch. The server-sent-events version is the fallback on a VPS.
- **[Shared hosting may not run Next.js 16 well, or may not offer PostgreSQL]** → Use Next's standalone build. Check the chosen host's Node.js support before committing to it. If it has no Postgres, use a managed Postgres, but test the delay from Ethiopia to that provider's region first.
- **[Better Auth setting names change between versions]** → Pin the version. Task 2.1 checks each setting in D2 against the installed docs, and tests cover each spec scenario.
- **[Hosting outside Ethiopia adds delay; local outages stop service]** → This is acceptable for v1, because payment confirmations need the internet anyway. The offline notice makes outages visible to staff.
- **[`use cache: private` keeps the user in the browser for up to 5 minutes]** → It is used only to draw the navigation. Every action checks the database again, so a deactivated user can't do anything even if a page still shows them as signed in.
- **[The Ably key leaking would let someone send fake signals]** → The key stays on the server only. Browsers get tokens that can only listen. Signals carry no data and only trigger refetches that check permissions.

## Migration Plan

1. There is no existing data. The first deploy runs the Prisma migrations (`prisma migrate deploy`), then a one-time script `pnpm seed:admin` that creates the first admin from environment settings and sets `mustChangePassword`.
2. Each host gets a short guide in `docs/deploy.md`: VPS (Docker Compose with the app and Postgres), shared hosting (standalone Node build), and Vercel (with Neon and Ably).
3. **Rollback:** deploy the previous build. Migrations only add things in this epic, so the database needs no rollback.

## Open Questions

- **Final host** (VPS, Yegara shared hosting, or Vercel). It doesn't change this design, only which deployment guide is used first.
- **Ably plan:** confirm the free tier's connection and message limits against the expected number of staff devices (about 15–25).
