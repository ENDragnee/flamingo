"""Flamingo's documents on the board: what the reader makes of them, and the states that follow.

The documents are samples.TREE, read by the real scripts/docs parser. Nothing here reaches GitHub.
"""

import copy
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import samples
from samples import GREEN, pull

import board
import repo

NOW = "2026-12-24T10:00:00Z"


def build(prs=(), details=None, work=None, branches=()):
    """A board with no GitHub issue at all, which is how Flamingo works."""
    prs = samples.pulls(*copy.deepcopy(list(prs)))
    return board.assemble([], prs, details or {}, list(branches), samples.flamingo_docs(), NOW, work)


def states(data, *keys):
    return tuple(data["items"][key]["state"] for key in keys)


def work(**more):
    return {"commits": 1, "last": "feat: prices", "at": "2026-12-24T09:58:00Z", "closes": [], "ticks": [], **more}


class Reading(unittest.TestCase):
    def test_epics_with_their_documents(self):
        epics = samples.flamingo_docs()["epics"]
        self.assertEqual(list(epics), ["01", "02", "03"])
        menu = epics["01"]
        self.assertEqual((menu["name"], menu["full"], menu["summary"]), ("Menu", "Menu with categories and prices", "Orders need a menu. It has categories."))
        self.assertEqual([kind for kind, *_ in menu["artifacts"]], ["plan", "plan", "plan", "design", "spec"])
        self.assertEqual((epics["02"]["needs"], epics["03"]["needs"], epics["03"]["state"]), (["01"], ["02"], "blocked"))

    def test_a_feature_with_its_tasks_and_tracks(self):
        feature = samples.flamingo_docs()["features"]["0102"]
        self.assertEqual((feature["ref"], feature["title"], feature["started"]), ("FEATURE-0102", "Categories", True))
        self.assertEqual(feature["outcome"], "Categories as in DEC-0001 and design.md D1.")
        self.assertEqual([(t["key"], t["number"], t["track"], t["done"]) for t in feature["tasks"]], [
            ("0102.1", "2.1", "backend", True),
            ("0102.2", "2.2", "frontend", False),
        ])
        self.assertEqual(feature["tasks"][1]["title"], "Add the categories screen")
        self.assertEqual(feature["tasks"][1]["accept"], ["Verify it with Playwright"])
        self.assertEqual([d["id"] for d in feature["decisions"]], ["DEC-0001", "EPIC-01/D1"])
        self.assertEqual([d["mark"] for d in feature["decisions"]], ["DEC-0001", "D1."])
        self.assertEqual(feature["artifacts"][0], ["plan", "Tasks", "openspec/changes/add-menu/tasks.md", "2-feature-0102--categories-menu-catalog"])
        self.assertEqual(samples.flamingo_docs()["features"]["0101"]["artifacts"][1:], [
            ["spec", "Menu catalog", "openspec/changes/add-menu/specs/menu-catalog/spec.md"],
            ["design", "ARCH-001 Menu", "docs/architecture/ARCH-001-menu.md"],
            ["design", "Epic design", "openspec/changes/add-menu/design.md"],
        ])

    def test_each_track_waits_for_what_it_builds_on(self):
        features = samples.flamingo_docs()["features"]
        needs = {task["key"]: task["needs"] for code in ("0103", "0201") for task in features[code]["tasks"]}
        self.assertEqual(needs["0103.1"], ["0102.1"])  # Only task 2.1, whatever the track.
        backend = ["0101.1", "0102.1", "0103.1"]
        self.assertEqual(needs["0201.1"], backend)  # Backend builds on backend tasks of all of EPIC-01.
        self.assertEqual(needs["0201.2"], ["0101.1", "0101.2", "0102.1", "0102.2", "0103.1", "0103.2"])
        self.assertEqual(features["0201"]["needs"], ["0101", "0102", "0103"])  # The feature: whole features.

    def test_questions_and_proposed_decisions_wait_for_the_user(self):
        waiting = {row["id"]: row for row in samples.flamingo_docs()["waiting"]}
        self.assertEqual(list(waiting), ["DEC-0002", "Q-01"])
        self.assertEqual((waiting["Q-01"]["epics"], waiting["Q-01"]["advice"], waiting["Q-01"]["line"]), (["02"], "Proposed: they do.", 9))
        self.assertEqual(waiting["DEC-0002"]["decisions"][0]["mark"], "DEC-0002")

    def test_a_broken_document_is_reported_not_thrown(self):
        tree = {**samples.TREE, "openspec/changes/add-orders/tasks.md": "# Tasks\n\n## 1. Orders\n"}
        found = json.loads(samples.exported(tuple(tree.items())))
        self.assertIn("heading must read", " ".join(found["problems"]))


class States(unittest.TestCase):
    """The same answers as pnpm docs:next, worked out from the boxes and the Depends on lines."""

    def test_from_the_boxes_and_the_dependencies(self):
        data = build()
        # pnpm docs:next calls 0102 active; with nobody on it, the board says it is partly done.
        self.assertEqual(states(data, "0101", "0102", "0103", "0201"), ("done", "partly", "ready", "blocked"))
        self.assertEqual(states(data, "0102.1", "0102.2", "0103.1", "0201.1"), ("done", "ready", "ready", "blocked"))
        self.assertEqual(data["items"]["0201"]["unmet"], ["0103", "0102"])  # Named by feature, not by task.
        self.assertEqual(data["items"]["0201.1"]["unmet"], ["0103"])
        self.assertEqual(data["items"]["0102"]["apps"], ["backend", "frontend"])
        self.assertEqual(data["items"]["0102"]["url"], "https://github.com/ENDragnee/flamingo/blob/main/openspec/changes/add-menu/tasks.md#2-feature-0102--categories-menu-catalog")

    def test_one_track_can_start_before_the_other(self):
        data = build()
        tree = samples.flamingo_docs()
        tree["features"]["0103"]["tasks"][0]["done"] = True  # 3.1, the last backend task of EPIC-01.
        with mock.patch.object(samples, "flamingo_docs", lambda: tree):
            data = build()
        self.assertEqual(states(data, "0201.1", "0201.2", "0201"), ("ready", "blocked", "ready"))
        self.assertEqual(data["items"]["0201.2"]["unmet"], ["0102", "0103"])

    def test_the_epic_without_tasks_and_the_questions(self):
        data = build()
        self.assertEqual(data["epics"]["03"]["state"], "blocked")
        question = data["items"]["Q-01"]
        self.assertEqual((question["kind"], question["ref"], question["epic"], question["issue"]), ("decision", "Q-01", "02", None))
        self.assertTrue(question["url"].endswith("blob/main/STATUS.md?plain=1#L9"))
        self.assertEqual(data["items"]["DEC-0002"]["decisions"][0]["id"], "DEC-0002")
        self.assertEqual(data["items"]["0201"]["needs"], ["0101", "0102", "0103"])  # Questions block nothing.

    def test_nothing_can_be_closed_without_an_issue(self):
        data = build()
        self.assertEqual((data["filed"], data["faults"]), (0, []))
        self.assertFalse(any(item["finished"] or item["issue"] for item in data["items"].values()))

    def test_a_pull_request_names_its_feature(self):
        prs = [pull(40, state="open", title="Prices (FEATURE-0103)", features=["0103"], head="claude/prices-ab12cd")]
        data = build(prs, {40: GREEN})
        self.assertEqual((states(data, "0103"), data["items"]["0103"]["prs"]), (("building",), [40]))
        self.assertIn("r40", data["items"])  # Green and not reviewed: it waits for you.


class Branches(unittest.TestCase):
    """The documents name no branch. A branch named for a feature, or one that ticks its boxes, counts."""

    def test_a_branch_named_for_the_feature(self):
        data = build(work={"feature/0103-prices": work()})
        self.assertEqual(states(data, "0103"), ("building",))
        self.assertEqual((data["items"]["0103"]["branch"], data["items"]["0103"]["work"]["last"]), ("feature/0103-prices", "feat: prices"))

    def test_a_ticked_box_finishes_its_task(self):
        ticks = ["add-menu:3.1", "add-menu:3.2"]
        data = build(work={"claude/prices-ab12cd": work(ticks=ticks)})
        self.assertEqual(states(data, "0103.1", "0103.2", "0103.3", "0103"), ("built", "built", "ready", "building"))
        data = build(work={"claude/prices-ab12cd": work(ticks=[*ticks, "add-menu:3.3"])})
        self.assertEqual(states(data, "0103"), ("built",))

    def test_work_on_a_blocked_feature_shows_too(self):
        data = build(work={"claude/feature-0201-orders-9f3e21": work()})
        self.assertEqual(states(data, "0201", "0201.1"), ("building", "blocked"))

    def test_merged_given_up_and_unrelated_branches_do_not_count(self):
        merged = [pull(41, head="feature/0103-prices")]
        self.assertEqual(states(build(merged, work={"feature/0103-prices": work()}), "0103"), ("ready",))
        self.assertEqual(states(build(work={"feature/0103-prices": work(at="2026-12-01T00:00:00Z")}), "0103"), ("ready",))
        self.assertEqual(states(build(work={"claude/vigilant-williams-ee00f5": work()}), "0103"), ("ready",))

    def test_the_newest_branch_wins(self):
        older = work(at="2026-12-23T09:00:00Z", last="feat: old")
        data = build(work={"feature/0103-prices": older, "feature/0103-prices-again": work()})
        self.assertEqual(data["items"]["0103"]["branch"], "feature/0103-prices-again")


class FromMain(unittest.TestCase):
    """read_docs on a real small git repository: the documents come from origin/main, not the checkout."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        (self.folder / "scripts" / "board").mkdir(parents=True)
        for patch in (mock.patch.object(repo, "HERE", self.folder / "scripts" / "board"), mock.patch.object(repo, "MAIN", "main")):
            patch.start()
            self.addCleanup(patch.stop)
        self.git = samples.git_repo(self.folder)
        samples.write_tree(self.folder)
        self.git("add", "-A")
        self.git("commit", "-qm", "docs")

    def test_it_reads_main_and_not_the_checkout(self):
        self.git("checkout", "-qb", "feature/0103-prices")
        tasks = self.folder / "openspec/changes/add-menu/tasks.md"
        tasks.write_text(tasks.read_text().replace("- [ ] 3.1", "- [x] 3.1"))
        self.git("commit", "-qam", "feat: prices")
        docs = repo.read_docs()
        self.assertEqual([task["done"] for task in docs["features"]["0103"]["tasks"]], [False, False, False])
        self.assertEqual(docs["epics"]["01"]["summary"], "Orders need a menu. It has categories.")
        self.assertEqual(docs["problems"], [])
        found = repo.read_work({"feature/0103-prices"}, {})["feature/0103-prices"]
        self.assertEqual((found["commits"], found["ticks"]), (1, ["add-menu:3.1"]))

    def test_every_branch_but_main(self):
        self.git("branch", "feature/0201-orders")
        self.git("checkout", "-qb", "claude/other")
        (self.folder / "x.ts").write_text("x\n")
        self.git("add", "-A")
        self.git("commit", "-qm", "feat: x")
        self.assertEqual(sorted(repo.read_work(None, {})), ["claude/other"])  # The other has no commit and no worktree.


if __name__ == "__main__":
    unittest.main()
