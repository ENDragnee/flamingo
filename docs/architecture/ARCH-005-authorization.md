---
id: ARCH-005
title: Authorization: roles and capabilities
status: draft
updated: 2026-12-19
---

# ARCH-005 · Authorization: roles and capabilities

Roles, capabilities and where they are checked. The decisions are DEC-0017 (check inside each use case, from one map) and DEC-0025 (in-process engine, no sidecar).

maya-flix kept capabilities (what exists and is rolled out) apart from permissions. Flamingo has 7 fixed roles and one venue, so `@waldo/capabilities` holds both. It is the single map that design D3 asked for:

```ts
export const CAPABILITY_CATALOG = [
  { key: "round.send",      module: "service", name: "Send a round to the cashier" },
  { key: "round.approve",   module: "service", name: "Approve or reject rounds", screen: "/cashier" },
  { key: "ticket.advance",  module: "service", name: "Move station tickets",      screen: "/station" },
  { key: "menu.mark-sold-out", module: "menu", name: "Mark items sold out" },
  { key: "stock.receive",   module: "stock",   name: "Receive stock", flag: "stock" },
  // …
] as const satisfies readonly CapabilityDefinition[];

export const ROLE_GRANTS = {
  admin:        ["*"],
  waiter:       ["bill.open", "round.send", "ticket.serve", "payment.take", "call.attend", …],
  bartender:    ["bill.open-tab", "round.send", "ticket.advance:bar", "menu.mark-sold-out", …],
  cashier:      ["round.approve", "payment.take", "day.close", "menu.mark-sold-out", …],
  kitchen:      ["ticket.advance:kitchen", "menu.mark-sold-out", "stock.view:kitchen"],
  front_desk:   ["booking.manage", "folio.post", "reservation.manage", "request.decide", …],
  housekeeping: ["room.status"],
} satisfies Record<StaffRole, readonly GrantKey[]>;
```

- `packages/auth/src/access.ts` gives Better Auth's admin endpoints (create, ban, set role, set password, sessions) to the manager roles only (`managerRoles: ["admin"]`), without impersonation. Every other role gets none. What a role may do in the app is decided by the policies below, not by Better Auth.
- Navigation draws each role's screens from the capabilities that carry a `screen`.
- Rules about specific records stay in `core/*/domain`, for example: an owner-only edit, a waiter may open a bill only on their own or an unassigned table, a discount above the limit needs approval.
- Feature flags (`flag: "stock"`) are evaluated per caller (DEC-0026, ARCH-006 §9). A capability whose flag is off for the caller is hidden and refused.

## 1. The engine (`@waldo/authz`)

A generic, dependency-free policy engine that runs in the app's process (DEC-0025).

| Concept      | Shape                                                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Principal    | `{ id, roles, attributes? }`; from the session                                                                          |
| Resource     | `{ kind, id?, attributes? }`; attributes carry what rules test, such as `ownerId` or `scope`                            |
| Policy       | One per kind: `{ kind, actions?, rules }`. `actions` is the vocabulary; a rule naming another action throws at start-up |
| Rule         | `{ name?, effect?: "allow" \| "deny", roles, actions, when? }`; `"*"` for any role or action                            |
| Derived role | A role held only for one resource, decided by a condition (`owner`)                                                     |
| Decision     | `{ allowed, reason, kind, action, rule? }`; reasons `allowed`, `denied-by-rule`, `no-matching-rule`, `no-policy`        |

Default-deny, deny-overrides, and a condition that throws fails closed. `allowedActions()` lists what a principal may do on a resource, for showing buttons.

## 2. Flamingo's policies (`@waldo/capabilities`)

`createCapabilityAuthorizer()` compiles the catalog and `ROLE_GRANTS` into one policy per kind: `round.approve` is action `approve` on kind `round`. `*` becomes an allow-all rule, a scoped grant (`ticket.advance:bar`) allows only a resource whose `scope` attribute matches, and a capability whose flag is off gets a deny rule, so even admin is refused. Core modules add record rules through `extraRules`. `can(role, key, { scope, flags })` and `screensFor(role)` keep their signatures and run on this authorizer. With `flagsOf(principal)`, the flag rule reads the flags the guard put on the principal instead of a fixed set, so a flag targeted at one role or user applies to them alone.

## 3. The guard

`createGuard({ authenticate, authorizer })` is the one handler every entry point uses: `identify(headers)`, `requirePrincipal(headers)` and `authorize(headers, resource, action)`. It throws `AuthenticationError` (401 `unauthenticated`) or `AuthorizationError` (403 `forbidden`), which `@waldo/api`'s error handler turns into the standard `{ error }` envelope. Its `onDenied` callback sees every refusal before it is thrown; Flamingo writes each as a buffered `auth.denied` audit entry (ARCH-006 §7).

- **Authentication** is `createSessionAuthenticator(auth, roles)` from `@waldo/auth`: Better Auth's `getSession` against Postgres on every call, refusing banned accounts and unknown roles.
- **In the API**, `requirePrincipal(guard)` and `requireAction(guard, resource, action)` are Hono middleware that put the principal on `c.var.principal`.
- **In the app**, `apps/web/src/server/auth.ts` builds Flamingo's `auth` and `guard`, and the `/api` route passes both to `createApiHandler`.

## Code

`packages/authz/`, `packages/capabilities/src/policies.ts`, `packages/auth/src/server.ts`, `packages/api/src/middleware/principal.ts`, `apps/web/src/server/auth.ts`.
