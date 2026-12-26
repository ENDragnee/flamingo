# Proposal

## Why

Phones on the venue's Wi-Fi retry, every staff request reads grants and flags, the ordering screens read the whole menu, and a waiter's inbox refetches on every signal. Redis takes those reads and short-lived records off Postgres and carries live updates between instances. A signal published after the commit could also be lost if the process stopped in between.

## What Changes

- Redis is used only when `REDIS_ENABLED=true` (DEC-0037); without it everything works on Postgres and in-process fallbacks.
- Sign-in and password-change limits, the guard's grants and flags, the orderable menu and each person's inbox are kept in Redis, and each write clears what it changed after its commit.
- Idempotency keys are kept in Redis when it is on (DEC-0038).
- Signals go through a Postgres outbox and are delivered at least once; a person's own topic carries the notification or call itself (DEC-0039).

## Capabilities

### New Capabilities
- `platform-cache`: what is kept in Redis, and how a write clears it

### Modified Capabilities
- `live-updates`: signals survive a crash between commit and publish; a person's own topic carries the record

## Depends On

- `add-staff-access`
- `add-menu-and-venue`
- `add-table-service`
