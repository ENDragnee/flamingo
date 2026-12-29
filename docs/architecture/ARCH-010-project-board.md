---
id: ARCH-010
title: Project board
status: current
updated: 2026-12-29
---

# ARCH-010 · Project board

`pnpm board` serves a live page of the project on `http://localhost:9001`: every epic and feature with its tasks and its progress in each track, the pull requests as stacks, the branches being worked on, the questions and decisions waiting for an answer, and the places where GitHub, the documents and `main` disagree. This document covers where its data comes from, the rules it applies on top of the documents' own (`docs/README.md`, "Tracking features"), and its code. Running it is in [`local-development.md`](../local-development.md). Why it replaced the generated `pnpm docs:board` is DEC-0032.

The board was copied from another project of the same owner and keeps its pull-request, branch, stack and "is it on main" logic unchanged; only the document reader, the constants and the page's names and colours are Flamingo's (§6).

## 1. Where the data comes from

| Data                                                                 | Source                                                                                                                                                            |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epics, features, tasks, tracks, dependencies, states, decisions, IDs | The documents on `main`, read by `scripts/docs` (§2)                                                                                                              |
| Open questions and decisions to confirm                              | The Open questions table of `STATUS.md` and DEC records with `status: proposed`                                                                                   |
| Pull requests, checks, reviews                                       | GitHub through `gh`. Merged ones are kept in `scripts/board/.cache/`, and only changes are read again                                                             |
| What somebody is working on                                          | Every local branch, and branches on GitHub after a fetch (§3)                                                                                                     |
| What is on `main`, and which track a pull request changes            | git, after a fetch; a changed file's track comes from its path (`APP_PATHS` in `repo.py`: `packages/ui` is frontend, the API and `packages/*` backend, and so on) |
| The specs, design and ARCH documents shown beside a feature          | Files on `main` under `docs/` and `openspec/`                                                                                                                     |

The page asks every 3 seconds while it is visible. Local branches are read then, so a commit shows within seconds; GitHub is asked once a minute.

## 2. Reading the documents

The board does not parse Markdown itself. It copies `STATUS.md`, `docs/decisions/`, `docs/architecture/` and `openspec/changes/` from `origin/main` into `scripts/board/.cache/main/` (`git archive`), then runs `node scripts/docs/cli.mjs json --root <that folder>`. That command prints what `scripts/docs/lib.mjs` collects for `pnpm docs` and `pnpm docs:next`: every entry with its file, line and anchor, the dependency graph with each feature's and task's state, and the problems `pnpm docs:check` would report. So the board and `pnpm docs:next` cannot disagree about what a document says.

Reading `main` rather than the checkout is deliberate: a box ticked on a branch is work in flight (§3), not a finished task.

From the export the board builds:

- **Epics** from each change's `README.md`, with the proposal's "Why" as summary. An epic without `tasks.md` is listed under "No tasks yet".
- **Features** from each `## n. FEATURE-NNMM` group, and **tasks** from its checkboxes, each with its track. A task's title is its text up to "; verify", and what follows is its check.
- **What a feature waits for:** its `Depends on:` line and its epic's `depends:`, as `docs/README.md` defines them. A dependency on part of a feature (`FEATURE-0108 (8.1–8.3)`) is shown as the whole feature.
- **Decisions** cited by a feature's tasks (DEC records and `EPIC-NN/Dn`), shown in its Design tab.
- **Waiting for you:** each open question (`Q-NN`) and each proposed DEC.

## 3. States

`rules.py` decides every state, and the first match wins.

| State       | A feature or task is in it when                                                                      |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| Done        | Every box is ticked on `main`                                                                        |
| In progress | A branch is working on it, or a pull request for it is open                                          |
| To merge    | Its open boxes are ticked on a branch, or its pull request is complete; it still has to reach `main` |
| Blocked     | Something it waits for is not done                                                                   |
| Partly done | Some of its tasks are on `main` and some not, and nobody works on the rest                           |
| Ready       | Everything else                                                                                      |

- **Partly done is not In progress.** `pnpm docs:next` calls a feature with some boxes ticked active; the board says Partly done until a branch or pull request works on it, so a feature whose backend is on `main` and whose screens nobody has started does not look under way. Ready to start lists it like a ready one.
- **Progress by track.** Each feature has a bar per track (backend, frontend, shared), counting its tasks: solid on `main`, striped under way, pale still to do (`Rules.sides`). A feature with no tasks counts as one, in the tracks of its pull requests. The table's Progress by track column and the epic summary show them.
- **Needs manual check.** A view in the sidebar lists the features on `main` that a person still has to try: the ones an open check names (`add_manual_checks`). The original also reads a list of manual checks; Flamingo keeps none, so `docs["manual"]` is empty. A manual check holds up nothing.
- **Tracks.** A task waits only for the tasks its track builds on, by the rule in `docs/README.md` ("A track's view"). A shared task waits like a frontend one. A feature is ready when one of its tracks can start, so Ready to start can list a feature whose frontend is still blocked; its brief says which track can start.
- **Work on a branch.** A branch works on a feature when its name carries the feature's four digits as a word (`feature/0208-menu-screens`, `claude/feature-0104-staff`), or when its commits tick a box of it. It counts from its first commit, or as soon as a worktree has it checked out, and stops counting after 7 days without a change or once its pull request is merged or closed.
- **A ticked box finishes its task**, as `Closes #N` does for an issue: the task is To merge until the tick reaches `main`.
- **A pull request belongs to a feature** when its title or branch names it, or when its body names that one feature only.
- **Is a merge on `main`?** GitHub says "merged" also when a pull request went into another branch. The board asks git: a merge counts when its merge commit is on `main`, or every commit of it is there as the same commit, the same patch or under the same subject line. The label `recovered` marks one whose work came back another way.

## 4. What does not add up

| Fault                                 | Rule                                                           |
| ------------------------------------- | -------------------------------------------------------------- |
| Merged, but its code is not on `main` | It went into a branch that had already landed                  |
| Merged pull requests not on `main`    | They sit inside a pull request that is still open              |
| Open with no checks                   | Nothing tested it for more than 15 minutes (`HAS_CI`, §5)      |
| Commits with no pull request          | A branch with work that is not on `main`, untouched for 7 days |

The faults about issues (finished but open, a dropped blocker, an issue that disagrees with `tasks.md`) need GitHub issues and stay silent while there are none.

## 5. Writing, and what Flamingo turns off

The original board records checks and decisions and closes issues on GitHub from the page. Flamingo tracks work in `tasks.md` and has no issues, so nothing on the page writes: the record form of a question says where its answer goes instead (`STATUS.md`, then a DEC). The write path stays and works for any item that has an issue.

Every write needs a `POST` with the page's own `Host` and `Origin` and a random token the server puts into the page at each start. The server listens on `127.0.0.1` only, runs `gh` without a shell, and serves files only from `docs/` and `openspec/` as they are on `main`. Prototypes, which run script, would be served from a second origin (`127.0.0.1` while the board is on `localhost`); `PROTOTYPE_DIRS` in `repo.py` is empty, so none are.

Constants to change when Flamingo changes:

| Constant         | File        | Now                                              | Change it when                                |
| ---------------- | ----------- | ------------------------------------------------ | --------------------------------------------- |
| `HAS_CI`         | `rules.py`  | `True`: CI runs on every pull request (DEC-0033) | CI stops running on pull requests             |
| `PROTOTYPE_DIRS` | `repo.py`   | empty                                            | a prototype folder should open from the board |
| `APP_PATHS`      | `repo.py`   | the folders of ARCH-002 §1                       | a package or app folder is added              |
| `REPO`           | `github.py` | the GitHub repository                            | the repository moves                          |

## 6. Differences from the original

- The document reader is new (§2). The original read GitHub issues first and its own status tables second; Flamingo's items all come from the documents.
- Apps are tracks (`backend`, `frontend`, `shared`), from the task tags and from changed paths, each with its own colour (`--backend`, `--frontend`, `--shared` in `board.css`).
- A feature with some boxes ticked and nobody on it is Partly done, not In progress (§3).
- The original's list of manual checks (`docs/plans/manual-checks.md`) has no Flamingo counterpart (§3).
- Dropped: the places and labels of the original's issues, its records, diagram and prototype tabs, its status tables, and the planned-pull-request graph, which needs issues.
- The page uses Flamingo's tokens from `packages/ui` (DEC-0030 for the dark theme) and the Flamingo mark; every text pair has a contrast of at least 4.8:1 in both themes.

## 7. For a new session

Read this section and you can use the board, show your work on it and change it.

**Start it.** `curl -s -o /dev/null -w '%{http_code}\n' http://localhost:9001` answers `200` when it runs already: use it, and leave a board you did not start running, because another session or the user looks at it. Otherwise run `pnpm board` in the background (`--port 9100` when 9001 is taken). It needs `gh`, signed in, and nothing to install or build.

**Read it without a browser.** `GET /api/board` answers with everything the page shows; ask `localhost`, since `127.0.0.1` only serves prototypes. This prints what is under way, what can start and what does not add up:

```bash
curl -s http://localhost:9001/api/board | python3 -c '
import json, sys
answer = json.load(sys.stdin)
board = answer["board"]
print("read at", board["at"], "error:", answer["error"])
for item in board["items"].values():
    if item["kind"] == "feature" and item["state"] in ("building", "built", "partly", "ready"):
        print(item["state"], item["ref"], item["title"], [(s["app"], s["main"], s["total"]) for s in item["sides"]])
for fault in board["faults"]:
    print("!", fault["title"], "->", fault["fix"])'
```

| Field of an item    | Meaning                                                                            |
| ------------------- | ---------------------------------------------------------------------------------- |
| `id`                | `0903` a feature, `0903.4` its task 3.4, `Q-07` an open question, `DEC-…`          |
| `kind`              | `feature`, `task`, `decision`, `check`, `review`                                   |
| `state`             | `done`, `building` (In progress), `built` (To merge), `partly`, `ready`, `blocked` |
| `track`, `apps`     | A task's track, and the tracks a feature touches                                   |
| `sides`             | Per track: tasks on `main`, under way, and in all                                  |
| `parent`, `parts`   | The feature of a task, and the tasks of a feature                                  |
| `unmet`, `held`     | What it waits for, and what waits for it                                           |
| `prs`, `work`       | Its pull requests, and the branch working on it with its last commit               |
| `manual`, `toCheck` | What a person still has to try by hand                                             |

The first answer can be old: the board asks GitHub at most once a minute, and only while somebody looks. Compare `board.at` (UTC) with your change and ask again after a few seconds.

**Show your work.** Name the branch with the feature's four digits as a word (`claude/feature-0908-stock-screens`); it counts as soon as a worktree has it checked out (§3). Commit each step: the last commit shows within seconds, before any push. Tick the task's box in `tasks.md` when it is finished and checked; the task is then To merge until the tick reaches `main`. Name the feature in the pull request's title.

**When something looks wrong.**

| You see                                   | Why                                                                      | What to do                                                |
| ----------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------- |
| Your work does not show                   | The branch name does not carry the feature's digits, or its PR is closed | Rename the branch, or tick a box of the feature on it     |
| A document edit does not show             | Documents are read from `origin/main`, not from a checkout (§2)          | Merge it first                                            |
| A merged pull request is "not on main"    | It went into the branch of another pull request                          | Bring its code to `main`, or label it `recovered`         |
| A message on top of the page, `error` set | GitHub did not answer, or `gh` is signed out; the last good board stays  | Read `error.text`; the user signs in with `gh auth login` |

**Change it.** States, blockers and faults are `rules.py` with a test in `test_rules.py`; what is read from git or the documents is `repo.py` with `test_repo.py` or `test_docs.py`; what is asked of GitHub is `github.py` (delete `.cache/` for a new field); the page is `page/`. Restart the server after a Python change, reload the page after a page change, and run `pnpm test:board`. Keep to the Python standard library and plain JavaScript, and correct this document when a rule changes.

**Do not** post to the server: its buttons close issues under the user's name. Do not hold up a task for a check by hand, and do not build a second tracker: `tasks.md`, branches and pull requests are enough.

## Decisions

DEC-0032 (a live board in Python replaces the generated one), DEC-0033 (CI, which `HAS_CI` follows). The track rule and the dependency syntax are `docs/README.md`, "Tracking features".

## Code

| Path                                                    | What it does                                                         |
| ------------------------------------------------------- | -------------------------------------------------------------------- |
| `scripts/board/server.py`                               | HTTP server, security checks, `--port`                               |
| `scripts/board/board.py`                                | Refreshes in the background and builds the JSON for the page         |
| `scripts/board/rules.py`                                | States, what waits for what, faults. Pure functions                  |
| `scripts/board/repo.py`                                 | git, the copy of `main`, and the board's view of the documents       |
| `scripts/board/github.py`                               | The only file that runs `gh`                                         |
| `scripts/board/writer.py`                               | Record, close, retry, undo, for items with an issue                  |
| `scripts/board/page/`                                   | The page: plain JavaScript modules and `board.css`, nothing to build |
| `scripts/docs/cli.mjs` (`json`), `scripts/docs/lib.mjs` | The export the board reads                                           |
| `scripts/board/tests/`                                  | `pnpm test:board`; no test reaches GitHub                            |

The tests cover the rules, the reader against a small Flamingo tree read through the real `scripts/docs`, a real small git repository with branches that tick boxes, the writer against a stand-in for `gh`, and every request the server must refuse. They need Python 3.9 or later, git and Node, and run in `pnpm test` and so in CI.
