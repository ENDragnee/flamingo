---
id: DEC-0022
title: oxlint, oxfmt, dependency-cruiser and syncpack replace Biome
status: accepted
date: 2026-12-15
decided-by: user
epics: [EPIC-01]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0022 · oxlint, oxfmt, dependency-cruiser and syncpack replace Biome

## Context

The starter app used Biome. The user's other monorepos (maya-flix) use oxlint and oxfmt, with dependency-cruiser for layer rules and syncpack for versions.

## Decision

oxlint for linting, oxfmt for formatting (double quotes), dependency-cruiser for the layer rules and syncpack to keep dependency versions in step.

## Options considered

| Option                         | For                                                         | Against                          |
| ------------------------------ | ----------------------------------------------------------- | -------------------------------- |
| The maya-flix toolset (chosen) | Same rules and habits across projects; layer rules enforced | Four tools instead of one        |
| Biome                          | One fast tool                                               | No layer rules or version checks |

## Consequences

Ignore lists live in `.oxfmtrc.json` (`ignorePatterns`); oxfmt does not read `.oxfmtignore`.

## Source

ARCH-002 §3
