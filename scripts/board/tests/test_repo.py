import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import samples

import github
import repo


class PullRequests(unittest.TestCase):
    """A real, small git repository with the three ways code can reach main."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        for patch in (mock.patch.object(repo, "HERE", self.folder), mock.patch.object(repo, "MAIN", "main")):
            patch.start()
            self.addCleanup(patch.stop)
        self.git("init", "-q", "-b", "main")
        self.git("config", "user.name", "Test")
        self.git("config", "user.email", "test@example.com")
        self.git("config", "commit.gpgsign", "false")
        self.commit("start", "README.md")

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.folder, capture_output=True, text=True, check=True).stdout.strip()

    def commit(self, subject, name, text="x\n"):
        file = self.folder / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)
        self.git("add", "-A")
        self.git("commit", "-qm", subject)
        return self.git("rev-parse", "HEAD")

    def merge(self, branch, into):
        self.git("checkout", "-q", into)
        self.git("merge", "-q", "--no-ff", "-m", f"Merge {branch}", branch)
        return self.git("rev-parse", "HEAD")

    def place(self, oid, **more):
        prs = samples.pulls(samples.pull(1, oid=oid, **more))
        repo.place_prs(prs, {})
        return prs[1]

    def test_a_merge_into_main(self):
        self.git("checkout", "-qb", "one")
        for name in ("a", "b", "c"):
            self.commit(f"feat: {name}", f"apps/web/src/features/menu/{name}.ts")
        self.commit("feat: d", "packages/ui/src/d.ts")
        self.commit("feat: e", "packages/core/src/menu/e.ts")
        pr = self.place(self.merge("one", "main"))
        self.assertEqual((pr["onMain"], pr["files"], pr["apps"]), (True, 5, ["frontend", "backend"]))
        self.assertEqual(pr["appFiles"], {"frontend": 4, "backend": 1})

    def lost_merge(self):
        """`two` goes into `one` after `one` has landed."""
        self.git("checkout", "-qb", "one")
        self.commit("feat: one", "one.ts")
        self.git("checkout", "-qb", "two")
        work = self.commit("feat: two", "two.ts")
        self.merge("one", "main")
        return self.merge("two", "one"), work

    def test_a_merge_that_missed_main(self):
        oid, _ = self.lost_merge()
        self.assertFalse(self.place(oid)["onMain"])
        self.assertTrue(self.place(oid, labels=["recovered"])["onMain"])

    def test_the_same_patch_reached_main_later(self):
        oid, work = self.lost_merge()
        self.git("checkout", "-q", "main")
        self.git("cherry-pick", work)
        self.assertTrue(self.place(oid)["onMain"])

    def test_a_changed_patch_with_the_same_subject_reached_main(self):
        oid, _ = self.lost_merge()
        self.git("checkout", "-q", "main")
        self.commit("feat: two", "two.ts", "after a rebase\n")
        self.assertTrue(self.place(oid)["onMain"])

    def test_only_half_of_the_work_reached_main(self):
        self.lost_merge()
        self.git("checkout", "-q", "two")
        self.commit("feat: three", "three.ts")
        oid = self.merge("two", "one")
        self.git("checkout", "-q", "main")
        self.commit("feat: three", "three.ts", "after a rebase\n")
        self.git("checkout", "-q", "one")
        self.assertTrue(self.place(oid)["onMain"])
        self.git("checkout", "-qb", "four")
        self.commit("feat: four", "four.ts")
        self.commit("feat: three", "three.ts", "again\n")
        self.assertFalse(self.place(self.merge("four", "one"))["onMain"])

    def test_branches_that_hold_unmerged_work(self):
        _, work = self.lost_merge()
        landed = self.git("rev-parse", "main")
        found = repo.count_ahead([{"name": "two", "oid": work}, {"name": "old", "oid": landed}])
        self.assertEqual([(branch["name"], branch["ahead"]) for branch in found], [("two", 1)])


    def test_work_on_a_branch_before_its_pull_request(self):
        names, seen = {"feat/one", "feat/two", "feat/three", "feat/gone"}, {}
        self.git("branch", "feat/two")
        self.assertEqual(repo.read_work(names, seen), {})  # A branch that nobody has open yet.

        self.git("checkout", "-qb", "feat/one")
        started = repo.read_work(names, seen)["feat/one"]
        self.assertEqual((started["commits"], started["last"], started["closes"]), (0, "", []))
        self.assertRegex(started["at"], r"^\d{4}-\d\d-\d\dT")

        self.commit("feat: first step", "one.ts")
        self.commit("feat: last step\n\nCloses #7", "one.ts", "y\n")
        self.git("checkout", "-qb", "feat/three")
        self.commit("feat: on top", "three.ts")
        self.git("checkout", "-q", "main")
        work = repo.read_work(names, seen)
        self.assertEqual([(name, w["commits"], w["last"], w["closes"]) for name, w in work.items()], [
            ("feat/one", 2, "feat: last step", [7]),
            ("feat/three", 3, "feat: on top", [7]),
        ])

    def test_a_branch_that_only_github_has(self):
        self.git("checkout", "-qb", "feat/one")
        oid = self.commit("feat: from someone else", "one.ts")
        self.git("checkout", "-q", "main")
        self.git("branch", "-qD", "feat/one")
        self.git("update-ref", "refs/remotes/origin/feat/one", oid)
        self.assertEqual(repo.read_work({"feat/one"}, {})["feat/one"]["last"], "feat: from someone else")


class PullRequestText(unittest.TestCase):
    def tidy(self, **more):
        base = {"n": 1, "title": "feat: x", "body": "", "head": "feat/x", "merged": None, "state": "open"}
        return github.tidy_pr({**base, **more})

    def test_which_issues_and_features_it_names(self):
        pr = self.tidy(title="feat(web): x (FEATURE-1301)", body="Closes #7. Part of #2, refs #7.\nSee FEATURE-0901.")
        self.assertEqual((pr["closes"], pr["mentions"], pr["features"], pr["title"]), ([7], [2], ["1301"], "feat(web): x"))
        self.assertEqual(self.tidy(head="feature/0208-menu-screens")["features"], ["0208"])
        self.assertEqual(self.tidy(head="claude/feature-0104-staff-967d45")["features"], ["0104"])
        self.assertEqual(self.tidy(head="claude/vigilant-williams-ee00f5")["features"], [])
        self.assertEqual(self.tidy(body="FEATURE-0801 and FEATURE-0802")["features"], [])


class Documents(unittest.TestCase):
    def test_tables(self):
        text = "### Open questions\n\n| ID | Epics |\n| -- | -- |\n| Q-01 | EPIC-04 |\n| Q-02 | `—` |\n\n## Next\n"
        self.assertEqual(repo.table_rows(text, "Open questions"), [{"ID": "Q-01", "Epics": "EPIC-04"}, {"ID": "Q-02", "Epics": "`—`"}])

    def test_the_first_clause_becomes_the_title(self):
        long = "Do ticket numbers restart at B-1 and K-1 each business day? The specs only say they count up."
        self.assertEqual(repo.question_title(long), "Do ticket numbers restart at B-1 and K-1 each business day?")

    def test_task_titles_end_before_their_check(self):
        text = "Add the `/change-password` page and send refused users there; verify the scenario in Playwright"
        self.assertEqual(repo.task_title(text), "Add the /change-password page and send refused users there")
        self.assertEqual(repo.checks_of(text), ["Verify the scenario in Playwright"])
        self.assertEqual(repo.checks_of("Add a page"), [])
        self.assertEqual(repo.change_title("add-staff-access"), "Staff access")
        self.assertEqual(repo.change_name("2026-12-26-add-staff-access"), "add-staff-access")



if __name__ == "__main__":
    unittest.main()
