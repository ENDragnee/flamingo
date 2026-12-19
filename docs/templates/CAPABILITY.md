# Capability template

A capability document describes a part of the system as built: what it does, its rules, and where the code is. Write one when an epic ships a capability (`openspec archive`), at `docs/features/<capability>/README.md`, where `<capability>` is the folder name in `openspec/specs/`. Copy from the heading down. The requirements stay in `openspec/specs/<capability>/spec.md`; this document links to them and adds the code map.

# <Capability>

**Epic:** EPIC-NN (`add-…`) · **Status:** Built / Partial · **Requirements:** [`openspec/specs/<capability>/spec.md`](../../../openspec/specs/<capability>/spec.md) · **Decisions:** DEC-NNNN, EPIC-NN/Dn

## What it does

Who uses it and the journey, in a few sentences.

## Rules

The invariants, each with where it is enforced (database constraint, use case, capability check).

## API

| Method | Path | Capability | Errors |
| ------ | ---- | ---------- | ------ |

## Screens

| Route | Role | Width checked |
| ----- | ---- | ------------- |

## Code map

| Concern   | Path                                      |
| --------- | ----------------------------------------- |
| Use cases | `packages/core/src/<module>/application/` |
| Routes    | `packages/api/src/routes/…`               |
| Screens   | `apps/web/src/app/(staff)/…`              |
| Tests     | …                                         |
