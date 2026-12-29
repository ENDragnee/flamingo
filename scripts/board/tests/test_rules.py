import copy
import unittest
from unittest import mock

import samples
from fake_gh import issue_of
from samples import GREEN, ISSUES, NO_DOCS, PULLS, pull, pulls

import board
import rules

NOW = "2026-12-24T10:00:00Z"


def build(issues=ISSUES, prs=PULLS, details=None, docs=NO_DOCS, branches=(), work=None):
    prs = pulls(*copy.deepcopy(list(prs)))
    return board.assemble(copy.deepcopy(list(issues)), prs, details or {}, list(branches), docs, NOW, work)


def states(data):
    return {key: item["state"] for key, item in data["items"].items()}


def change(number, **more):
    """The sample issues with one of them changed."""
    return [{**issue, **more} if issue["number"] == number else issue for issue in ISSUES]


CLOSED = {"state": "CLOSED", "stateReason": "COMPLETED"}


class Titles(unittest.TestCase):
    def test_short_title(self):
        for title, short in [
            ("FEATURE-0203 · Menu items", "Menu items"),
            ("feat(api)!: menu items", "Menu items"),
            ("Check: refund a bill", "Refund a bill"),
            ("Docs: how we work", "How we work"),
            ("Admin staff screen (FEATURE-0104, task 4.7)", "Admin staff screen"),
            ("Sold out: bar items too", "Sold out: bar items too"),
        ]:
            self.assertEqual(rules.short_title(title), short)

    def test_text_and_done_when_of_an_issue(self):
        body = "<!-- template -->\n\n## What\n\nSell cards.\nIn birr.\n\n## Done when\n\n- [ ] It works\n- Paid\n\n## Notes\n\n- No"
        self.assertEqual(rules.first_paragraph(body), "Sell cards. In birr.")
        self.assertEqual(rules.done_when(body), ["It works", "Paid"])


class Items(unittest.TestCase):
    def test_kinds_keys_and_parents(self):
        data = build()
        kinds = {key: item["kind"] for key, item in data["items"].items()}
        self.assertEqual(kinds, {"1301": "feature", "1302": "feature", "i4": "task", "i5": "check", "i6": "decision"})
        self.assertEqual(data["epics"]["13"]["name"], "Gift cards")
        self.assertEqual(data["items"]["1301"]["parts"], ["i4"])
        self.assertIsNone(data["items"]["i5"]["place"])
        self.assertEqual(data["items"]["1301"]["apps"], ["frontend"])

    def test_a_check_and_its_bug_belong_to_the_epic_they_hold_up(self):
        items = build([*change(5, blockedBy=[9]), issue_of(9, "Does not work: buy", ["bug"])])["items"]
        self.assertEqual((items["i5"]["epic"], items["i9"]["epic"]), ("13", "13"))

    def test_an_old_closed_issue_that_nothing_needs_is_left_out(self):
        data = build([*ISSUES, issue_of(9, "fix(web): old", ["bug"], **{"state": "CLOSED", "reason": "COMPLETED"})])
        self.assertNotIn("i9", data["items"])

    def test_documents_fill_in_what_has_no_issue(self):
        doc = {
            "title": "Redeem a gift card", "epic": "13", "status": "planned", "needs": ["1301"], "outside": "", "prs": [],
            "path": "docs/x.md", "outcome": "A viewer pays with a card.",
        }
        docs = {
            **NO_DOCS,
            "features": {"1303": doc, "1301": {**doc, "title": "Other"}, "1304": {**doc, "status": "dropped"}},
            "waiting": [{"text": "Which bank?", "title": "Which bank?", "advice": "", "decision": True, "features": ["1303"], "numbers": []}],
        }
        items = build(docs=docs)["items"]
        self.assertEqual(items["1301"]["title"], "Buy a gift card")  # The issue wins.
        self.assertNotIn("1304", items)
        self.assertEqual(items["1303"]["state"], "blocked")
        question = next(item for item in items.values() if item["title"] == "Which bank?")
        self.assertEqual((question["kind"], question["issue"], question["epic"]), ("decision", None, "13"))
        self.assertIn(question["id"], items["1303"]["needs"])



class Sides(unittest.TestCase):
    """How far a feature is in each track."""

    TASKS = [
        issue_of(1, "EPIC-13 · Gift cards", ["epic"]),
        issue_of(2, "FEATURE-1301 · Buy a gift card", parent=1),
        issue_of(3, "feat(api): sell a card", ["track:backend"], parent=2, state="CLOSED", reason="COMPLETED"),
        issue_of(4, "feat(web): buy a card", ["track:frontend"], parent=2),
        issue_of(5, "test: buy a card end to end", ["track:shared"], parent=2),
    ]

    def look(self, issues=None, prs=(), key="1301"):
        item = build(issues or self.TASKS, prs)["items"][key]
        return item["state"], {side["app"]: (side["main"], side["moving"], side["total"]) for side in item["sides"]}

    def test_a_feature_with_some_tasks_done_is_partly_done_not_ready(self):
        state, sides = self.look()
        self.assertEqual(state, "partly")
        self.assertEqual(sides, {"backend": (1, 0, 1), "frontend": (0, 0, 1), "shared": (0, 0, 1)})

    def test_an_open_pull_request_is_under_way(self):
        state, sides = self.look(prs=[pull(100, state="open", closes=[4])])
        self.assertEqual((state, sides["frontend"], sides["shared"]), ("building", (0, 1, 1), (0, 0, 1)))

    def test_a_dropped_task_does_not_count(self):
        dropped = {**self.TASKS[4], "state": "CLOSED", "stateReason": "NOT_PLANNED"}
        self.assertNotIn("shared", self.look([*self.TASKS[:4], dropped])[1])

    def test_a_feature_shows_a_track_that_none_of_its_tasks_names(self):
        feature = issue_of(2, "FEATURE-1301 · Buy a gift card", ["track:shared"], parent=1)
        self.assertEqual(self.look([self.TASKS[0], feature, *self.TASKS[2:4]])[1]["shared"], (0, 0, 1))

    def test_a_task_without_a_track_still_counts(self):
        self.assertEqual(self.look([*self.TASKS, issue_of(6, "Remove the old key", parent=2)])[1][""], (0, 0, 1))

    def test_a_feature_without_tasks_counts_as_one(self):
        self.assertEqual(self.look(ISSUES, PULLS, "1302"), ("blocked", {"frontend": (0, 0, 1)}))

    def test_planned_work_with_no_track_counts_without_one(self):
        feature = issue_of(2, "FEATURE-0801 · Booking requests", parent=1)
        epic = issue_of(1, "EPIC-08 · Public site", ["epic"])
        self.assertEqual(self.look([epic, feature], key="0801")[1], {"": (0, 0, 1)})
        self.assertEqual(self.look([epic, {**feature, **CLOSED}], key="0801")[1], {"": (1, 0, 1)})

    def test_a_feature_belongs_to_the_tracks_of_its_tasks(self):
        self.assertEqual(build(self.TASKS, [])["items"]["1301"]["apps"], ["backend", "frontend", "shared"])


class ManualChecks(unittest.TestCase):
    """Work on main that a person still has to try."""

    ROW = {"title": "A real gift card", "link": "../responses/0400-cards.md#manual-checks", "where": "Preprod",
           "until": "Cards stay off", "features": ["1301"], "numbers": [5]}

    def look(self, issues=ISSUES, prs=PULLS, key="1301", waiting=(), rows=(ROW,)):
        docs = {**NO_DOCS, "manual": list(rows), "waiting": list(waiting)}
        item = build(issues, prs, docs=docs)["items"][key]
        return item["toCheck"], [check["title"] for check in item["manual"]]

    def waiting(self, text, *numbers):
        return {"text": text, "title": text, "advice": "", "decision": False, "features": ["1301"], "numbers": list(numbers)}

    def test_the_list_and_an_open_check_of_the_same_issue_are_one_check(self):
        self.assertEqual(self.look(), (True, ["A real gift card"]))
        self.assertEqual(self.look(rows=[]), (True, ["Buy a gift card at the bar"]))

    def test_a_finished_feature_stays_in_the_list_until_its_row_is_gone(self):
        issues = [{**issue, **CLOSED} if issue["number"] in (2, 5) else issue for issue in ISSUES]
        self.assertEqual(self.look(issues), (True, ["A real gift card"]))
        self.assertEqual(self.look(issues, rows=[]), (False, []))

    def test_an_open_row_of_the_status_file_counts_also_for_a_feature_with_an_issue(self):
        row = self.waiting("Turn the cards on", 77)
        self.assertEqual(self.look(waiting=[row])[1], ["A real gift card", "Turn the cards on"])
        self.assertEqual(self.look(waiting=[self.waiting("Buy one", 5)])[1], ["A real gift card"])

    def test_work_that_is_not_on_main_has_nothing_to_check_yet(self):
        self.assertEqual(self.look(key="1302", rows=[{**self.ROW, "features": ["1302"]}]), (False, ["A real gift card"]))

    def test_the_steps_open_on_github(self):
        docs = {**NO_DOCS, "manual": [self.ROW]}
        url = build(docs=docs)["items"]["1301"]["manual"][0]["url"]
        self.assertTrue(url.endswith("/blob/main/docs/responses/0400-cards.md#manual-checks"), url)


class States(unittest.TestCase):
    def test_the_sample(self):
        self.assertEqual(
            states(build()), {"1301": "check", "1302": "blocked", "i4": "done", "i5": "ready", "i6": "ready"}
        )

    def test_a_check_does_not_stop_the_next_feature_but_a_decision_does(self):
        self.assertEqual(build()["items"]["1302"]["unmet"], ["i6"])
        self.assertEqual(states(build(change(6, **CLOSED)))["1302"], "ready")

    def test_a_feature_with_an_open_check_can_start(self):
        issues = [*ISSUES, issue_of(7, "FEATURE-1303 · Redeem", parent=1, blocked_by=[5])]
        self.assertEqual(states(build(issues))["1303"], "ready")

    def test_an_open_pull_request_means_building(self):
        prs = [*PULLS, pull(101, state="open", features=["1302"])]
        self.assertEqual(states(build(prs=prs, details={101: GREEN}))["1302"], "building")

    def test_merged_into_an_open_stack_is_not_done(self):
        prs = [pull(101, state="open", head="base"), pull(100, closes=[4], base="base", onMain=False)]
        data = build(change(4, state="OPEN"), prs, {101: GREEN})
        self.assertEqual((states(data)["i4"], states(data)["1301"]), ("built", "built"))
        self.assertEqual([fault["id"] for fault in data["faults"]], ["carried-101"])

    def test_a_check_waits_until_the_code_is_on_main(self):
        data = build(change(4, state="OPEN"), [])
        self.assertEqual(states(data)["i5"], "blocked")
        self.assertEqual(data["items"]["i5"]["unmet"], ["1301"])

    def test_a_task_waits_for_what_its_feature_waits_for(self):
        data = build([*ISSUES, issue_of(7, "feat(web): send form", parent=3)])
        self.assertEqual(data["items"]["i7"]["unmet"], ["i6"])

    def test_a_feature_can_move_while_one_of_its_tasks_can(self):
        extra = [issue_of(7, "feat(api): send", parent=3), issue_of(8, "feat(web): form", parent=3, blocked_by=[7])]
        issues = [*change(6, **CLOSED), *extra]
        self.assertEqual(states(build(issues))["1302"], "ready")
        issues[-2] = {**issues[-2], "blockedBy": [9]}
        issues.append(issue_of(9, "Decision: which provider?", ["decision"]))
        self.assertEqual(states(build(issues))["1302"], "blocked")

    def test_a_circle_does_not_hang(self):
        issues = change(2, blockedBy=[3, 5])
        self.assertEqual(states(build(issues))["1302"], "blocked")


class Progress(unittest.TestCase):
    """Work shows from its first commit, before there is a pull request."""

    TASKS = [
        issue_of(6, "Decision: can a gift card expire?", ["decision"], state="CLOSED", reason="COMPLETED"),
        issue_of(7, "feat(api): send", parent=3, body="Send it.\n\nBranch: `feat/1302-api`"),
        issue_of(8, "feat(web): form", parent=3, blocked_by=[7], body="Branch: feat/1302-web"),
    ]
    ISSUES = [*(issue for issue in ISSUES if issue["number"] != 6), *TASKS]

    def look(self, prs=PULLS, details=None, **work):
        found = {"commits": 1, "last": "feat: send", "at": "2026-12-24T09:58:00Z", "closes": []}
        named = {f"feat/1302-{name}": {**found, **more} for name, more in work.items()}
        data = build(self.ISSUES, prs, details, work=named)
        return data, tuple(states(data)[key] for key in ("i7", "i8", "1302"))

    def test_a_branch_with_work_is_in_progress(self):
        self.assertEqual(self.look()[1], ("ready", "blocked", "ready"))
        data, found = self.look(api={})
        self.assertEqual(found, ("building", "blocked", "building"))
        self.assertEqual(data["items"]["i7"]["work"]["last"], "feat: send")

    def test_work_on_a_blocked_task_shows_too(self):
        self.assertEqual(self.look(web={"commits": 0, "last": ""})[1], ("ready", "building", "building"))

    def test_a_commit_that_closes_the_issue_finishes_the_task(self):
        self.assertEqual(self.look(api={"closes": [7]})[1], ("built", "blocked", "building"))
        self.assertEqual(self.look(api={"closes": [7]}, web={"closes": [7]})[1], ("built", "building", "building"))
        self.assertEqual(self.look(api={"closes": [7]}, web={"closes": [7, 8]})[1], ("built", "built", "built"))

    def test_finished_work_does_not_make_the_next_task_ready(self):
        self.assertEqual(self.look(api={"closes": [7]})[0]["items"]["i8"]["unmet"], ["i7"])

    def test_work_that_was_given_up_or_already_merged_does_not_count(self):
        self.assertEqual(self.look(api={"at": "2026-12-10T00:00:00Z"})[1][0], "ready")
        self.assertEqual(self.look(api={"at": "2026-12-10T00:00:00Z", "closes": [7]})[1][0], "built")
        self.assertEqual(self.look(api={"at": ""})[1][0], "ready")
        merged = [*PULLS, pull(102, head="feat/1302-api", mentions=[7])]
        self.assertEqual(self.look(merged, api={})[1][0], "ready")

    def test_a_pull_request_that_closes_the_task_only_has_to_merge(self):
        def state(details=None, **more):
            prs = [*PULLS, pull(102, state="open", head="feat/1302-api", **{"closes": [7], **more})]
            return self.look(prs, {102: {**GREEN, "closes": more.get("closes", [7]), **(details or {})}}, api={})[1][0]

        self.assertEqual(state(), "built")
        self.assertEqual(state(checks=[]), "built")
        self.assertEqual(state(closes=[], mentions=[7]), "building")
        self.assertEqual(state(draft=True), "building")
        self.assertEqual(state({"review": "CHANGES_REQUESTED"}), "building")
        self.assertEqual(state({"conflict": True}), "building")
        self.assertEqual(state({"checks": [{"name": "Tests", "result": "FAILURE"}]}), "building")
        self.assertEqual(state({"checks": [{"name": "Tests", "result": "CANCELLED"}]}), "built")


class Consequences(unittest.TestCase):
    def test_what_a_check_closes(self):
        check = build()["items"]["i5"]
        self.assertEqual((check["finishes"], check["stays"]), (["1301"], []))

    def test_a_feature_with_a_second_check_stays_open(self):
        issues = [*change(2, blockedBy=[5, 7]), issue_of(7, "Check: on a phone", ["check"])]
        check = build(issues)["items"]["i5"]
        self.assertEqual((check["finishes"], check["stays"]), ([], [["1301", 1]]))

    def test_what_a_decision_holds_and_frees(self):
        decision = build([*ISSUES, issue_of(7, "feat(web): send form", parent=3)])["items"]["i6"]
        self.assertEqual(sorted(decision["held"]), ["1302", "i7"])
        self.assertEqual(sorted(decision["frees"]), ["1302", "i7"])

    def test_what_was_finished_before_does_not_count_as_freed(self):
        other = issue_of(9, "FEATURE-1303 · Refund a gift card", parent=1)
        data = build([*ISSUES, other], [*PULLS, pull(102, closes=[9])])
        self.assertTrue(data["items"]["1303"]["finished"])
        self.assertEqual(data["items"]["i5"]["frees"], ["1301"])

    def test_a_mention_does_not_finish_a_task(self):
        issues = [*ISSUES, issue_of(7, "fix(web): total", ["bug"])]
        self.assertEqual(states(build(issues, [*PULLS, pull(102, mentions=[7])]))["i7"], "ready")
        self.assertTrue(build(issues, [*PULLS, pull(102, closes=[7])])["items"]["i7"]["finished"])


class Faults(unittest.TestCase):
    def ids(self, data):
        return [fault["id"] for fault in data["faults"]]

    def test_nothing_wrong(self):
        self.assertEqual(self.ids(build()), [])

    def test_merged_after_the_branch_below_landed(self):
        prs = [pull(100, head="base", closes=[4]), pull(101, base="base", onMain=False)]
        self.assertEqual(self.ids(build(prs=prs)), ["lost-101"])

    def test_finished_with_an_open_issue_can_be_closed(self):
        fault = build(change(5, **CLOSED))["faults"][0]
        self.assertEqual((fault["id"], fault["close"]), ("finished-1301", 2))

    @mock.patch.object(rules, "HAS_CI", True)
    def test_no_checks_dropped_and_forgotten_branch(self):
        issues = change(6, state="CLOSED", stateReason="NOT_PLANNED")
        branch = {"name": "feat/1302-old", "updated": "2026-12-01T00:00:00Z", "oid": "x", "ahead": 1}
        data = build(issues, [*PULLS, pull(103, state="open")], {103: {**GREEN, "checks": []}}, branches=[branch])
        self.assertEqual(self.ids(data), ["unchecked-103", "branch-feat~1302-old", "dropped-1302-i6"])

    @mock.patch.object(rules, "HAS_CI", False)
    def test_without_ci_no_checks_is_normal(self):
        data = build(prs=[*PULLS, pull(103, state="open")], details={103: {**GREEN, "checks": []}})
        self.assertEqual(self.ids(data), [])
        self.assertIsNone(data["prs"][103]["health"])
        self.assertFalse(data["ci"])


class Reviews(unittest.TestCase):
    def reviews(self, **more):
        data = build(prs=[*PULLS, pull(104, state="open")], details={104: {**GREEN, **more}})
        return [key for key, item in data["items"].items() if item["kind"] == "review"]

    @mock.patch.object(rules, "HAS_CI", True)
    def test_only_a_green_pull_request_without_review_asks_for_one(self):
        self.assertEqual(self.reviews(), ["r104"])
        self.assertEqual(self.reviews(reviewed=True), [])
        self.assertEqual(self.reviews(conflict=True), [])
        self.assertEqual(self.reviews(conflict=None), [])  # GitHub does not know yet.
        self.assertEqual(self.reviews(checks=[{"name": "Tests", "result": "PENDING"}]), [])
        self.assertEqual(self.reviews(checks=[]), [])

    @mock.patch.object(rules, "HAS_CI", False)
    def test_without_ci_a_pull_request_with_no_checks_asks_for_review(self):
        self.assertEqual(self.reviews(checks=[]), ["r104"])
        self.assertEqual(self.reviews(checks=[{"name": "Tests", "result": "FAILURE"}]), [])


if __name__ == "__main__":
    unittest.main()
