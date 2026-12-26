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
            self.commit(f"feat: {name}", f"apps/video/web/{name}.ts")
        pr = self.place(self.merge("one", "main"))
        self.assertEqual((pr["onMain"], pr["files"], pr["apps"]), (True, 3, ["web"]))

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
        self.assertEqual(self.tidy(head="feat/0807-start")["features"], ["0807"])
        self.assertEqual(self.tidy(body="FEATURE-0801 and FEATURE-0802")["features"], [])


class Documents(unittest.TestCase):
    def test_tables_and_ranges(self):
        text = "## 3. Active Features (12)\n\n| ID | Status |\n| -- | -- |\n| A | done |\n| B | `ready` |\n\n## 4. Next\n"
        self.assertEqual(repo.table_rows(text, "Active Features"), [{"ID": "A", "Status": "done"}, {"ID": "B", "Status": "`ready`"}])
        self.assertEqual(repo.features_in("FEATURE-0806 – FEATURE-0808, FEATURE-0812"), ["0806", "0807", "0808", "0812"])
        self.assertEqual(repo.outside_of("FEATURE-0806, DEC-0101, a real phone"), "a real phone")

    def test_the_first_clause_becomes_the_title(self):
        long = "Should web show the title logo on the home hero? The field takes one."
        self.assertEqual(repo.question_title(long), "Should web show the title logo on the home hero?")

    def test_decisions_name_their_features(self):
        text = "### DEC-0200 · Cards never expire\n\n**Status:** Accepted · **Date:** 2026-12-01 · **Features:** FEATURE-1301, FEATURE-1302 · **Supersedes:** —\n"
        found = repo.read_decisions({"docs/features/cards/decisions.md": text})["DEC-0200"]
        self.assertEqual((found["title"], found["date"], found["features"]), ("Cards never expire", "2026-12-01", ["1301", "1302"]))


if __name__ == "__main__":
    unittest.main()
