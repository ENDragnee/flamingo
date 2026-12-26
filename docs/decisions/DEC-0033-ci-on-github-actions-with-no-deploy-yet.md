---
id: DEC-0033
title: CI on GitHub Actions, with no deploy yet
status: accepted
date: 2026-12-26
decided-by: user (asked for CI modelled on the owner's other project, with no CD yet, PR #30)
epics: []
answers: —
supersedes: []
superseded-by: []
---

# DEC-0033 · CI on GitHub Actions, with no deploy yet

## Context

ARCH-002 §3.5 named the checks CI should run, but the repository had no workflows: every check ran only on the machine of whoever committed. Pull requests were stacked and merged into one another, so a red check could go unseen until it reached `main`. The owner's other project runs one shared set of checks from its pull-request workflow and from its preprod workflow, and deploys from the latter. Flamingo has nowhere to deploy to yet.

## Decision

GitHub Actions on GitHub-hosted runners runs one reusable workflow, `checks.yml`: every check in `AGENTS.md`, the API contract and the end-to-end tests. `ci.yml` calls it for each pull request and when a pull request's base branch changes. `preprod.yml` calls it on every push to `main`. Nothing is built for release or deployed. The jobs and their services are in ARCH-002 §3.6.

## Options considered

| Option                                                    | For                                                            | Against                                                                                     |
| --------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Checks on pull requests and on `main`, no deploy (chosen) | A red pull request is seen before merge; `main` is known green | Runner minutes                                                                              |
| Checks on pull requests only                              | Fewer runs                                                     | What merges together on `main` is never checked as a whole                                  |
| Copy the other project's workflows whole                  | Proven                                                         | Self-hosted runners, a shared Turbo cache, image builds and a deploy Flamingo does not have |

## Consequences

- The project board counts a pull request without checks as a fault again (`HAS_CI`, ARCH-010 §5).
- A deploy is a new job in `preprod.yml`, after `checks`, and a new DEC for where it deploys.
- The other project's stack scripts (skipping a pull request's run while the one below runs, re-running the bottom of a stack) are left out; they can be added if stacked runs cost too much.
