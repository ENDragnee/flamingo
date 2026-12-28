# Spec Delta

## Purpose

What the app keeps in Redis, and how a write keeps it current.

## ADDED Requirements

### Requirement: Redis only when switched on
The app SHALL use Redis only when `REDIS_ENABLED` is `true`. With it off, `REDIS_URL` SHALL be ignored and every feature SHALL work on Postgres and in-process fallbacks.

#### Scenario: A URL alone does not turn Redis on
- **WHEN** `REDIS_URL` is set and `REDIS_ENABLED` is not
- **THEN** the app starts without connecting to Redis

### Requirement: A write is read back at once
After a write that changes cached data has answered, the next request, the writer's included, SHALL read the change.

#### Scenario: Sold out shows on the next read
- **WHEN** a bartender marks an item sold out
- **THEN** the next `GET /api/v1/menu` shows it sold out

#### Scenario: A rolled-back write clears nothing
- **WHEN** a menu write fails inside its transaction
- **THEN** the cached menu is kept

### Requirement: Retries are answered once
A retried request with the same `Idempotency-Key` from the same caller SHALL get the first answer again, whether Redis is on, off or down.

#### Scenario: Redis is down
- **WHEN** Redis does not answer while a phone retries an approval
- **THEN** the key is kept in Postgres and the retry gets the first answer
