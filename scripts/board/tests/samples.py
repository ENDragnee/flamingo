"""Small issues, pull requests and documents for the tests."""

import json
import subprocess
import sys
import tempfile
from functools import cache
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent), str(HERE)]

from fake_gh import issue_of  # noqa: E402

import repo  # noqa: E402

NO_DOCS = {"epics": {}, "features": {}, "waiting": [], "manual": [], "decisions": 0}


def pull(number, **more):
    """A merged pull request on main, unless told otherwise."""
    pr = {
        "n": number,
        "title": f"Change {number}",
        "author": "ada",
        "state": "merged",
        "draft": False,
        "created": f"2026-12-01T10:{number % 60:02d}:00Z",
        "merged": "2026-12-02T10:00:00Z",
        "updated": "2026-12-02T10:00:00Z",
        "base": "main",
        "head": f"branch-{number}",
        "oid": f"{number:040d}",
        "url": f"https://github.com/test/pull/{number}",
        "labels": [],
        "closes": [],
        "mentions": [],
        "features": [],
        "epics": [],
        "onMain": True,
        "files": 5,
        "appFiles": {},
        "apps": [],
    }
    if more.get("state") == "open":
        pr.update(merged=None, onMain=False)
    return {**pr, **more}


def pulls(*prs):
    return {pr["n"]: pr for pr in prs}


GREEN = {
    "checks": [{"name": "Tests", "result": "SUCCESS"}],
    "conflict": False,
    "reviewed": False,
    "review": None,
    "commits": 2,
    "files": 5,
    "closes": [],
}

# Epic 13: feature 1301 is on main and waits for a check, 1302 needs 1301 and a decision.
ISSUES = [
    issue_of(1, "EPIC-13 · Gift cards", ["epic"]),
    issue_of(2, "FEATURE-1301 · Buy a gift card", ["track:frontend"], parent=1, blocked_by=[5]),
    issue_of(3, "FEATURE-1302 · Send a gift card", ["track:frontend"], parent=1, blocked_by=[2, 6]),
    issue_of(4, "feat(payments): sell a gift card", parent=2, state="CLOSED", reason="COMPLETED"),
    issue_of(5, "Check: buy a gift card at the bar", ["check"]),
    issue_of(6, "Decision: can a gift card expire?", ["decision"]),
]
PULLS = [pull(100, closes=[4])]


# ---------------------------------------------------------------- Flamingo's documents
#
# EPIC-01 has three features: 0101 is done, 0102 is half ticked, 0103 needs only task 2.1 of 0102.
# EPIC-02 inherits EPIC-01. EPIC-03 has no tasks.md yet. Q-01 and DEC-0002 wait for the user.

EPIC = "---\nid: EPIC-{n}\ntitle: {title}\n{more}---\n\n# add-{change}\n"
TREE = {
    "STATUS.md": """# Status

## Waiting on you

### Open questions

| ID   | Question                                     | Epics   | Proposed answer or note |
| ---- | -------------------------------------------- | ------- | ----------------------- |
| Q-01 | Do prices include tax? The brief does not say | EPIC-02 | They do                 |
""",
    "docs/decisions/DEC-0001-prices-in-santim.md": """---
id: DEC-0001
title: Prices are integers in santim
status: accepted
date: 2026-12-01
decided-by: user
epics: [EPIC-01]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0001 · Prices are integers in santim
""",
    "docs/decisions/DEC-0002-one-menu.md": """---
id: DEC-0002
title: One menu for the bar and the kitchen
status: proposed
date: 2026-12-02
decided-by: proposed by Claude
epics: [EPIC-01]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0002 · One menu for the bar and the kitchen
""",
    "docs/architecture/ARCH-001-menu.md": "---\nid: ARCH-001\ntitle: Menu\nstatus: current\nupdated: 2026-12-01\n---\n\n# ARCH-001 · Menu\n",
    "openspec/changes/add-menu/README.md": EPIC.format(n="01", title="Menu with categories and prices", more="", change="menu"),
    "openspec/changes/add-menu/proposal.md": "# Proposal\n\n## Why\n\nOrders need a menu.\nIt has categories.\n\n## What Changes\n\n- A menu\n",
    "openspec/changes/add-menu/design.md": "# Design\n\n## Decisions\n\n### D1. Categories have one level\n\nText.\n",
    "openspec/changes/add-menu/specs/menu-catalog/spec.md": "# Spec Delta\n",
    "openspec/changes/add-menu/tasks.md": """# Tasks

## 1. FEATURE-0101 · Schema (menu-catalog)

- [x] 1.1 [backend] Add the tables; verify a migration runs
- [x] 1.2 [frontend] Add the menu screen as in ARCH-001; verify it renders

## 2. FEATURE-0102 · Categories (menu-catalog)

Depends on: FEATURE-0101.

Categories as in DEC-0001 and design.md D1.

- [x] 2.1 [backend] Add categories; verify a duplicate name is refused
- [ ] 2.2 [frontend] Add the categories screen; verify it with Playwright

## 3. FEATURE-0103 · Prices

Depends on: FEATURE-0102 (2.1).

- [ ] 3.1 [backend] Add prices
- [ ] 3.2 [frontend] Add the price field
- [ ] 3.3 [shared] Run every check green
""",
    "openspec/changes/add-orders/README.md": EPIC.format(n="02", title="Orders", more="depends: [EPIC-01]\n", change="orders"),
    "openspec/changes/add-orders/tasks.md": """# Tasks

## 1. FEATURE-0201 · Orders

- [ ] 1.1 [backend] Add orders
- [ ] 1.2 [frontend] Add the order screen
""",
    "openspec/changes/add-rooms/README.md": EPIC.format(n="03", title="Rooms", more="depends: [EPIC-02]\n", change="rooms"),
}


def write_tree(folder, tree=TREE):
    for path, text in tree.items():
        file = Path(folder) / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)


@cache
def exported(tree=None):
    """What scripts/docs exports for TREE: the real parser, run once."""
    with tempfile.TemporaryDirectory() as folder:
        write_tree(folder, dict(tree) if tree else TREE)
        return json.dumps(repo.export_docs(Path(folder)))


def flamingo_docs():
    """The board's view of TREE, as read_docs gives it."""
    texts = {path: TREE[path] for path in ("STATUS.md", "openspec/changes/add-menu/proposal.md")}
    return repo.build_docs(json.loads(exported()), texts, set(TREE))


def git_repo(folder):
    run = lambda *args: subprocess.run(["git", *args], cwd=folder, capture_output=True, text=True, check=True)
    run("init", "-q", "-b", "main")
    run("config", "user.name", "Test")
    run("config", "user.email", "test@example.com")
    run("config", "commit.gpgsign", "false")
    return run
