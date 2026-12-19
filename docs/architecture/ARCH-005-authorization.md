---
id: ARCH-005
title: Authorization: roles and capabilities
status: draft
updated: 2026-12-19
---

# ARCH-005 · Authorization: roles and capabilities

Roles, capabilities and where they are checked. The decision is DEC-0017.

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

- `packages/auth/access.ts` builds Better Auth's `createAccessControl` statements and roles from `ROLE_GRANTS`, so the admin plugin and the app cannot disagree.
- Navigation draws each role's screens from the capabilities that carry a `screen`.
- Rules about specific records stay in `core/*/domain`, for example: an owner-only edit, a waiter may open a bill only on their own or an unassigned table, a discount above the limit needs approval.
- Feature flags (`flag: "stock"`, `"mpesa"`) come from `FEATURE_FLAGS` in env. A capability whose flag is off is hidden and refused.
