"""Small issues, pull requests and documents for the tests."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent), str(HERE)]

from fake_gh import issue_of  # noqa: E402

NO_DOCS = {"epics": {}, "features": {}, "waiting": [], "decisions": 0}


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
    issue_of(2, "FEATURE-1301 · Buy a gift card", ["area:web"], parent=1, blocked_by=[5]),
    issue_of(3, "FEATURE-1302 · Send a gift card", ["area:web"], parent=1, blocked_by=[2, 6]),
    issue_of(4, "feat(payments): sell a gift card", parent=2, state="CLOSED", reason="COMPLETED"),
    issue_of(5, "Check: buy a gift card on preprod", ["check", "at:preprod"]),
    issue_of(6, "Decision: can a gift card expire?", ["decision"]),
]
PULLS = [pull(100, closes=[4])]
