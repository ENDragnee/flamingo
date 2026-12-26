import copy
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import samples
from samples import ISSUES, NO_DOCS, PULLS, pulls

import board
import github
import repo
from writer import Refused, Stopped, Writer


class WithFakeGitHub(unittest.TestCase):
    """Runs the real writer against tests/fake_gh.py. Nothing here can reach GitHub."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / "github.json"
        self.save({"issues": copy.deepcopy(ISSUES), "comments": {}, "calls": [], "fail": {}})
        for patch in (
            mock.patch.dict(os.environ, {"BOARD_GH": str(samples.HERE / "fake_gh.py"), "FAKE_GH_STATE": str(self.file)}),
            mock.patch.object(repo, "save_cache"),
            mock.patch.object(repo, "load_cache", lambda name, fallback: fallback),
        ):
            patch.start()
            self.addCleanup(patch.stop)
        self.board = board.Board()
        self.board.docs = NO_DOCS
        self.board.parts = (pulls(*copy.deepcopy(PULLS)), {}, [], "ada")
        self.writer = Writer(self.board)
        self.steps = []

    def save(self, state):
        self.file.write_text(json.dumps(state))

    def change(self, edit):
        state = self.state()
        edit(state)
        self.save(state)

    def state(self):
        return json.loads(self.file.read_text())

    def issue(self, number):
        return next(issue for issue in self.state()["issues"] if issue["number"] == number)

    def run_action(self, action, **request):
        return self.writer.run(action, request, self.steps.append)


class Watching(WithFakeGitHub):
    """The page asks every few seconds. Only a change may cost anything."""

    def setUp(self):
        super().setUp()
        self.found = {}
        for patch in (
            mock.patch.object(repo, "read_work", lambda names, seen: {n: w for n, w in self.found.items() if n in names}),
            mock.patch.object(board, "WORK_SECONDS", 0),
            mock.patch.object(self.board, "start_refresh"),
        ):
            patch.start()
            self.addCleanup(patch.stop)
        issues = copy.deepcopy(ISSUES)
        issues[3].update(state="OPEN", stateReason=None, body="Branch: feat/1301-sell")
        self.board.parts = ({}, {}, [], "ada")
        self.board.put_together(issues)

    def test_a_commit_shows_without_reading_github(self):
        first = self.board.view()
        self.assertEqual(first["board"]["items"]["i4"]["state"], "ready")
        self.assertIsNone(self.board.view(first["version"])["board"])

        self.found["feat/1301-sell"] = {"commits": 1, "last": "feat: sell", "at": board.now(), "closes": [4]}
        with mock.patch.object(github, "read_issues", side_effect=AssertionError("asked GitHub")):
            second = self.board.view(first["version"])
        self.assertEqual(second["board"]["items"]["i4"]["state"], "built")
        self.assertEqual(second["board"]["at"], first["board"]["at"])  # The rest is as old as before.
        self.assertIsNone(self.board.view(second["version"])["board"])


class Recording(WithFakeGitHub):
    def test_a_passed_check_closes_itself_and_the_feature_it_finishes(self):
        result = self.run_action("record", issue=5, result="ok", note="Paid 50 birr.", expected=[5, 2])
        self.assertEqual(result["closed"], [5, 2])
        self.assertEqual([self.issue(n)["state"] for n in (5, 2, 1, 3)], ["CLOSED", "CLOSED", "OPEN", "OPEN"])
        comments = self.state()["comments"]
        self.assertEqual(comments["5"], ["Paid 50 birr."])
        self.assertIn("(#5) passed", comments["2"][0])
        self.assertIn("#100", comments["2"][0])
        self.assertEqual(self.steps, [{"done": 1, "total": 2}, {"done": 2, "total": 2}])
        self.assertEqual(self.board.data["items"]["1301"]["state"], "done")

    def test_an_answer_closes_only_the_decision(self):
        self.assertEqual(self.run_action("record", issue=6, result="ok", note="Never.", expected=[6])["closed"], [6])
        self.assertEqual(self.board.data["items"]["1302"]["state"], "ready")

    def test_a_failed_check_opens_a_bug_that_blocks_it(self):
        self.change(lambda state: state["issues"][4]["labels"].append("track:frontend"))
        result = self.run_action("record", issue=5, result="no", note="The total is wrong.", expected=[5, 2])
        self.assertEqual(result["bug"], "https://github.com/test/issues/7")
        bug = self.issue(7)
        self.assertEqual((bug["title"], bug["labels"]), ("Does not work: Buy a gift card at the bar", ["bug", "track:frontend"]))
        self.assertEqual(self.issue(5)["blockedBy"], [7])
        self.assertEqual(self.issue(5)["state"], "OPEN")
        self.assertEqual(self.board.data["items"]["i5"]["state"], "blocked")

    def test_closing_a_finished_item(self):
        self.change(lambda state: state["issues"][4].update(state="CLOSED", stateReason="COMPLETED"))
        self.assertEqual(self.run_action("close", issue=2, expected=[2])["closed"], [2])


class Refusing(WithFakeGitHub):
    def refused(self, action, changed, **request):
        with self.assertRaises(Refused) as caught:
            self.run_action(action, **request)
        self.assertEqual(caught.exception.plan_changed, changed)
        self.assertEqual(self.state()["calls"], [])

    def test_when_the_plan_is_not_what_the_person_saw(self):
        self.refused("record", True, issue=5, result="ok", note="", expected=[5])
        self.refused("record", True, issue=5, result="ok", note="")

    def test_what_makes_no_sense(self):
        self.refused("record", False, issue="5; rm", result="ok", expected=[5])
        self.refused("record", False, issue=2, result="ok", expected=[2])  # Not a check.
        self.refused("record", False, issue=6, result="ok", note=" ", expected=[6])  # No answer.
        self.refused("record", False, issue=5, result="no", note="", expected=[5, 2])  # No reason.
        self.refused("record", True, issue=99, result="ok", note="x", expected=[99])
        self.refused("close", True, issue=2, expected=[2])  # Its check is still open.
        self.refused("undo", False, id=1)

    def test_what_someone_else_closed_first(self):
        self.change(lambda state: state["issues"][4].update(state="CLOSED", stateReason="COMPLETED"))
        self.refused("record", True, issue=5, result="ok", note="x", expected=[5, 2])

    def test_a_check_that_still_waits(self):
        self.change(lambda state: state["issues"][4].update(blockedBy=[6]))
        self.refused("record", True, issue=5, result="ok", note="x", expected=[5, 2])

    def test_a_second_click_while_the_first_one_runs(self):
        with self.writer.lock:
            self.refused("record", False, issue=5, result="ok", note="x", expected=[5, 2])


class Failing(WithFakeGitHub):
    def test_it_stops_and_goes_on_from_there(self):
        self.change(lambda state: state["fail"].update({"close 2": "error connecting to api.github.com"}))
        with self.assertRaises(Stopped) as caught:
            self.run_action("record", issue=5, result="ok", note="Fine.", expected=[5, 2])
        self.assertEqual(caught.exception.kind, "unreachable")
        self.assertIn("Closed #5. Could not close #2", str(caught.exception))
        self.change(lambda state: state["fail"].clear())
        self.assertEqual(self.run_action("retry", id=caught.exception.id)["closed"], [5, 2])
        self.assertEqual(len(self.state()["comments"]["2"]), 1)  # The comment is not written twice.

    def test_undo_reopens_everything_in_reverse(self):
        done = self.run_action("record", issue=5, result="ok", note="Fine.", expected=[5, 2])
        self.assertEqual(self.run_action("undo", id=done["id"])["reopened"], [5, 2])
        self.assertEqual([self.issue(n)["state"] for n in (5, 2)], ["OPEN", "OPEN"])
        with self.assertRaises(Refused):
            self.run_action("undo", id=done["id"])

    def test_the_kinds_of_error(self):
        for said, kind in [
            ("To get started with GitHub CLI, please run:  gh auth login", "signed-out"),
            ("dial tcp: lookup api.github.com: no such host", "unreachable"),
            ("GraphQL: Resource not accessible", "refused"),
        ]:
            self.change(lambda state: state["fail"].update({"close 5": said}))
            with self.assertRaises(github.GitHubError) as caught:
                github.close_issue(5)
            self.assertEqual(caught.exception.kind, kind)


if __name__ == "__main__":
    unittest.main()
