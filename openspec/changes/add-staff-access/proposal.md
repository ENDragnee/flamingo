# Proposal

## Why

Every other Flamingo epic needs to know who is acting and what they may do. v0 had demo accounts with a shared password and no server-side checks. This epic gives Flamingo real staff accounts, role-based permissions, a tamper-proof audit trail and live screens.

## What Changes

- Staff sign in with email and password; sessions expire.
- Seven roles: admin, waiter, cashier, kitchen, bartender, front desk, housekeeping. The server enforces each role's permissions.
- Admin adds, edits, deactivates and reactivates staff accounts.
- An append-only audit log records sensitive actions (who, when, what, reason).
- Staff screens update live when another device changes shared data.

## Capabilities

### New Capabilities
- `staff-access`: staff accounts, sign-in, sessions, roles and permission checks
- `audit-log`: append-only record of sensitive and money-related actions
- `live-updates`: changes made on one device reach other staff screens without a reload

### Modified Capabilities
- None

## Depends On

- None. This is the first epic.

## Impact

- New database tables for staff accounts, sessions and audit entries.
- Authentication and session handling in the Next.js app.
- A live-update channel used by every later epic.

## Decisions

- Password reset is admin only (DEC-0011). No email provider is needed.
