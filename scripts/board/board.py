"""Puts GitHub, git and the documents together into the one JSON that the page draws."""

import secrets
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import github
import repo
import rules

REFRESH_SECONDS = 60
WORK_SECONDS = 2


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def assemble(issues, prs, details, branches, docs, moment, work=None):
    """Pure: the same input always gives the same board."""
    for number, detail in details.items():
        if number in prs:
            closes = sorted({*prs[number]["closes"], *detail["closes"]})
            prs[number].update(detail, closes=closes)
    for pr in prs.values():
        for key, value in {"checks": [], "conflict": None, "reviewed": False, "review": None, "commits": 0}.items():
            pr.setdefault(key, value)
    rules.link_stacks(prs)
    items, epics = rules.items_from_issues(issues)
    rules.add_items_from_docs(items, docs, github.URL)
    rules.link_prs(items, prs, docs)
    rules.link_work(items, prs, work or {}, moment)
    rules.add_reviews(items, prs)
    rules.work_out(items, prs)
    rules.add_manual_checks(items, docs, github.URL)
    for key, item in items.items():
        doc = docs["features"].get(key, {})
        item["text"] = item["text"] or doc.get("outcome", "")
        item["accept"] = item["accept"] or doc.get("accept", [])
        item["decisions"] = doc.get("decisions", item.get("decisions", []))
        item["artifacts"] = doc.get("artifacts", [])
    return {
        "url": github.URL,
        "epics": epic_list(items, epics, docs),
        "items": items,
        "prs": {pr["n"]: slim(pr) for pr in prs.values() if pr["state"] != "closed"},
        "faults": rules.faults(items, prs, issues, branches, docs, github.URL, moment),
        "unfiled": sum(not item["issue"] and item["kind"] != "review" for item in items.values()),
        "filed": sum(bool(item["issue"]) for item in items.values()),
        "problems": docs.get("problems", []),
        "ci": rules.HAS_CI,
    }


def slim(pr):
    keep = ("n title author state draft created merged updated base head parent onMain apps files epics url "
            "checks conflict reviewed review commits").split()
    return {**{key: pr[key] for key in keep}, "health": rules.health(pr) if pr["state"] == "open" else None}


def epic_list(items, epics, docs):
    out = {}
    for code in sorted({*epics, *docs["epics"], *(item["epic"] for item in items.values())}):
        doc = docs["epics"].get(code, {})
        issue = epics.get(code, {})
        needs = set(doc.get("needs", []))
        for item in items.values():
            if not doc and item["epic"] == code and item["kind"] == "feature":
                needs |= {items[need]["epic"] for need in item["needs"] if need in items and items[need]["kind"] == "feature"}
        out[code] = {
            "id": code,
            "name": "Not in an epic" if code == "00" else issue.get("name") or doc.get("name", f"Epic {code}"),
            "full": doc.get("full", ""),
            "state": doc.get("state", ""),
            "summary": doc.get("summary", ""),
            "needs": sorted(needs - {code, "00"}),
            "artifacts": doc.get("artifacts", []),
            "issue": issue.get("issue"),
        }
    return out


def saved_board():
    """The last board, unless a version that did not know the manual checks saved it."""
    data = repo.load_cache("board.json", None)
    return data if data and all("manual" in item for item in data["items"].values()) else None


class Board:
    """The last good board, kept in memory and on disk, and refreshed only while somebody looks."""

    def __init__(self):
        self.data = saved_board()
        self.error = None
        self.checked = 0.0
        self.reading = threading.Lock()
        self.docs, self.docs_at = None, None
        self.parts = None
        self.changes = 0  # Counts writes, so that a slow refresh cannot put old issues back.
        self.issues, self.read_at = [], None
        self.work, self.commits = {}, {}
        self.looked = 0.0
        self.looking, self.putting = threading.Lock(), threading.Lock()
        self.version = secrets.token_hex(4)  # Changes with the data, and with each start of the server.

    def view(self, have=None):
        """What the page gets. Starts a refresh in the background when the data is old.

        A page that already has this version gets no board, so it can ask every few seconds.
        """
        if time.monotonic() - self.checked > REFRESH_SECONDS or not self.checked:
            self.start_refresh()
        self.look_at_branches()
        version, data = self.version, self.data
        return {
            "board": None if have == version else data,
            "version": version,
            "error": self.error,
            "refreshing": self.reading.locked(),
        }

    def look_at_branches(self):
        """Show a commit or a new branch within seconds. This asks only git on this computer, never GitHub."""
        if not self.parts or time.monotonic() - self.looked < WORK_SECONDS or not self.looking.acquire(blocking=False):
            return
        try:
            if self.read_work() != self.work:
                self.put_together()
        finally:
            self.looked = time.monotonic()
            self.looking.release()

    def read_work(self):
        names = {rules.branch_of(issue) for issue in self.issues if issue["state"] == "OPEN"} - {""}
        if self.docs and self.docs["features"]:
            names = None  # The documents name no branch, so any branch may hold their work.
        return repo.read_work(names, self.commits)

    def start_refresh(self):
        if not self.reading.locked():
            threading.Thread(target=self.refresh, daemon=True).start()

    def refresh(self):
        """Read everything again. On a failure the old board stays, with the reason."""
        with self.reading:
            try:
                self.read()
                self.error = None
            except github.GitHubError as error:
                self.error = {"kind": error.kind, "text": str(error)}
            except Exception as error:  # A surprise in one document must not blank the page.
                self.error = {"kind": "broken", "text": f"{type(error).__name__}: {error}"}
            self.checked = time.monotonic()

    def read(self):
        changes = self.changes
        known = {pr["n"]: pr for pr in repo.load_cache("prs.json", [])}
        with ThreadPoolExecutor(4) as pool:
            issues = pool.submit(github.read_issues)
            opened = pool.submit(github.read_open)
            prs = pool.submit(github.read_prs, known)
            head = pool.submit(repo.fetch)
            issues, (details, branches, viewer), prs, head = (job.result() for job in (issues, opened, prs, head))
        repo.save_cache("prs.json", list(prs.values()))
        if head != self.docs_at:
            self.docs, self.docs_at = repo.read_docs(), head
        files = repo.load_cache("files.json", {})
        repo.place_prs(prs, files)
        repo.save_cache("files.json", files)
        self.parts = (prs, details, repo.count_ahead(branches), viewer)
        self.put_together(issues if changes == self.changes else github.read_issues())

    def reread_issues(self):
        """Fresh issues over the last pull requests: fast enough to run before and after a write."""
        self.changes += 1
        if not self.parts:
            self.read()
        else:
            self.put_together(github.read_issues())
        return self.data

    def put_together(self, issues=None):
        """Work out the board. Without new issues it takes the last ones, and keeps the time they were read."""
        with self.putting:
            if issues is not None:
                self.issues, self.read_at = issues, now()
            prs, details, branches, viewer = self.parts
            copy = {number: {**pr, "epics": list(pr["epics"])} for number, pr in prs.items()}
            self.work = self.read_work()
            board = assemble(self.issues, copy, details, branches, self.docs, now(), self.work)
            self.data = {**board, "at": self.read_at, "viewer": viewer}
            self.version = secrets.token_hex(4)
            repo.save_cache("board.json", self.data)
