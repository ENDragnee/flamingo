"""The rules of the board: what state an item is in, what it holds up, what a click will close.

Pure functions over plain data. Nothing here runs `gh` or git, so every rule has a unit test.
docs/architecture/ARCH-010-project-board.md describes the same rules in words.
"""

import hashlib
import posixpath
import re

# The documents know no state between "every box ticked" and done.
LANDED_STATUS = set()
# Where a check is done, from a label on its issue. Flamingo has none yet.
PLACES = {}
# The board filters by track (docs/README.md, "Tracking features"), from a label or from changed files.
APP_LABELS = {"track:backend": "backend", "track:frontend": "frontend", "track:shared": "shared"}
APPS = ["backend", "frontend", "shared"]
STATUS_FILE = "STATUS.md"
# Planned work with no task and no pull request yet takes no track from its epic.
EPIC_APPS = {}
TYPES = "feat|fix|docs|refactor|chore|perf|test|ci|build|style|revert|tracker"
PASSING = {"SUCCESS", "SKIPPED", "NEUTRAL"}
# CI cancels the runs in the middle of a stack, because the run of the top covers them.
UNDECIDED = {"PENDING", "CANCELLED"}
FORGOTTEN_MINUTES = 7 * 24 * 60
# CI runs on every pull request (.github/workflows/ci.yml), so a pull request with no checks is a fault.
# False makes no checks normal, for a repository without CI (docs/architecture/ARCH-010-project-board.md, §5).
HAS_CI = True


def feature_id(text):
    found = re.search(r"FEATURE-(\d{4})", text or "")
    return found[1] if found else None


def feature_of_branch(name):
    """The feature a branch is named for: feature/0208-menu-screens and claude/feature-0104-staff are."""
    found = re.search(r"(?:^|[/-])(\d{4})(?=-|$)", name or "")
    return found[1] if found else None


def epic_id(text):
    found = re.search(r"EPIC-(\d{2})", text or "")
    return found[1] if found else None


def short_title(title):
    """'FEATURE-1007 · Video sources' and 'feat(api): video sources' both read 'Video sources'."""
    title = re.sub(r"^(?:Epic|Feature|Check|Decision)\s*:\s*", "", title, flags=re.I)
    title = re.sub(r"^(?:FEATURE|EPIC)-\d+\s*[·:—–-]*\s*", "", title.strip())
    title = re.sub(rf"^(?:{TYPES})(?:\([^)]*\))?!?:\s+", "", title, flags=re.I)
    title = re.sub(r"\s*\((?:FEATURE|EPIC)-[^)]*\)", "", title).strip()
    return title[:1].upper() + title[1:]


def first_paragraph(body):
    for block in re.split(r"\n\s*\n", re.sub(r"<!--.*?-->", "", body or "", flags=re.S)):
        text = " ".join(line for line in block.splitlines() if not re.match(r"\s*(#|\||```|- \[)", line))
        if text.strip():
            return text.strip()[:600]
    return ""


def done_when(body):
    """The lines under '## Done when' of an issue."""
    part = re.search(r"^#+\s*(?:Done when|Acceptance criteria)\s*$(.*?)(?=^#|\Z)", body or "", re.S | re.M | re.I)
    return [line.strip() for line in re.findall(r"^\s*[-*]\s+(?:\[.\]\s*)?(.+)$", part[1] if part else "", re.M)][:12]


# ---------------------------------------------------------------- pull requests


def link_stacks(prs):
    """A pull request sits on another when its base branch is the other's head branch."""
    by_head = {}
    for pr in prs.values():
        by_head.setdefault(pr["head"], []).append(pr)
    for pr in prs.values():
        below = [other for other in by_head.get(pr["base"], []) if other["n"] != pr["n"]]
        pr["parent"] = (
            max(below, key=lambda other: (other["created"] <= pr["created"], other["n"]))["n"]
            if below and pr["base"] != "main"
            else None
        )


def carrier(pr, prs):
    """The open pull request that still has to merge before this one reaches main."""
    seen = set()
    while pr and pr["n"] not in seen:
        seen.add(pr["n"])
        if pr["state"] == "open":
            return pr
        if pr["onMain"]:
            return None
        pr = prs.get(pr["parent"])
    return None


def health(pr):
    """What is wrong with an open pull request, worst first. None means nothing is."""
    if any(check["result"] not in PASSING | UNDECIDED for check in pr["checks"]):
        return "tests fail"
    if not pr["checks"] and HAS_CI:
        return "no checks"
    if pr["conflict"]:
        return "conflicts"
    return None


def complete(pr):
    """The work is finished, as far as its author and the tests can tell. Someone has to merge it."""
    if pr["state"] == "merged":
        return True
    return not pr["draft"] and pr["review"] != "CHANGES_REQUESTED" and health(pr) in (None, "no checks")


def wants_review(pr):
    return (
        pr["state"] == "open"
        and not pr["draft"]
        and pr["base"] == "main"
        and not pr["reviewed"]
        and (bool(pr["checks"]) or not HAS_CI)
        and all(check["result"] in PASSING for check in pr["checks"])
        and pr["conflict"] is False
    )


# ---------------------------------------------------------------- items


def new_item(key, kind, epic, title, **more):
    item = {
        "id": key,
        "kind": kind,
        "epic": epic,
        "title": title,
        "ref": "",
        "issue": None,
        "url": "",
        "closed": None,
        "landed": False,
        "proposed": False,
        "place": None,
        "text": "",
        "needs": [],
        "outside": "",
        "parent": None,
        "parts": [],
        "prs": [],
        "closing": [],
        "apps": [],
        "branch": "",
        "work": None,
        "accept": [],
        "track": "",  # A task from the documents: backend, frontend or shared.
        "tick": "",  # The same task as a branch ticks it: change:number.
        "tracked": False,  # A feature from the documents whose tasks say what it waits for.
        "started": False,  # Some of its boxes are ticked on main, not all.
    }
    item.update(more)
    return item


def branch_of(issue):
    """The branch a task names on a line of its own: 'Branch: feat/1301-gift-card'."""
    found = re.search(r"^Branch:\s*`?([\w./-]+)`?\s*$", issue["body"] or "", re.M)
    return found[1] if found else ""


def items_from_issues(issues):
    """Turn GitHub issues into items, keyed by feature number or by i<issue number>."""
    by_number = {issue["number"]: issue for issue in issues}
    kinds, keys = {}, {}

    def labels(issue):
        return set(issue["labels"])

    for issue in issues:
        own = labels(issue)
        parent = by_number.get(issue["parent"])
        if "epic" in own:
            kind = "epic"
        elif own & {"check", "decision"}:
            kind = "check" if "check" in own else "decision"
        elif "bug" in own:
            kind = "bug"
        elif parent and "epic" in labels(parent):
            kind = "feature"
        else:
            kind = "task"
        kinds[issue["number"]] = kind
        code = feature_id(issue["title"]) if kind == "feature" else None
        if kind == "epic":
            keys[issue["number"]] = epic_id(issue["title"]) or f"i{issue['number']}"
        else:
            keys[issue["number"]] = code or f"i{issue['number']}"

    def epic_of(issue):
        seen = set()
        above = issue
        while above and above["number"] not in seen:
            seen.add(above["number"])
            if kinds[above["number"]] == "epic":
                return keys[above["number"]]
            above = by_number.get(above["parent"])
        return epic_id(issue["title"]) or "00"

    items, epics = {}, {}
    blocked_by_me = {n for issue in issues for n in issue["blockedBy"]}
    for issue in issues:
        number = issue["number"]
        closed = None
        if issue["state"] == "CLOSED":
            closed = "done" if issue["stateReason"] in (None, "COMPLETED") else "dropped"
        kind, key = kinds[number], keys[number]
        if kind == "epic":
            epics[key] = {"id": key, "issue": number, "url": issue["url"], "name": short_title(issue["title"])}
            continue
        parent = by_number.get(issue["parent"])
        in_plan = parent and kinds[parent["number"]] in ("feature", "epic")
        if closed and not in_plan and number not in blocked_by_me and kind != "feature":
            continue  # An old issue that nothing depends on.
        items[key] = new_item(
            key,
            kind,
            epic_of(issue),
            short_title(issue["title"]),
            ref=feature_id(issue["title"]) if kind == "feature" and feature_id(issue["title"]) else f"#{number}",
            issue=number,
            url=issue["url"],
            closed=closed,
            proposed="proposed" in labels(issue),
            place=next((place for label, place in PLACES.items() if label in labels(issue)), None),
            text=first_paragraph(issue["body"]),
            needs=[keys[n] for n in issue["blockedBy"] if n in keys],
            parent=keys[parent["number"]] if parent and kinds[parent["number"]] != "epic" else None,
            apps=[app for label, app in APP_LABELS.items() if label in labels(issue)],
            labels=sorted(labels(issue)),
            branch=branch_of(issue),
            accept=done_when(issue["body"]),
        )
    for item in items.values():
        if item["parent"] in items:
            items[item["parent"]]["parts"].append(item["id"])
    found = True
    while found:  # A check, or the bug that blocks it, belongs to the epic of what it holds up.
        found = False
        for item in items.values():
            for need in item["needs"] if item["epic"] != "00" else []:
                if need in items and items[need]["epic"] == "00":
                    items[need]["epic"] = item["epic"]
                    found = True
    return items, epics


def add_items_from_docs(items, docs, url):
    """Features, their tasks and the questions for the user that have no issue, from the documents on main."""
    status_file = f"{url}blob/main/{STATUS_FILE}"
    for code, doc in docs["features"].items():
        if code in items or doc["status"] == "dropped":
            continue
        place = f"{url}blob/main/{doc['path']}" + (f"#{doc['anchor']}" if doc.get("anchor") else "")
        waits = doc["status"] in ("planned", "blocked")
        items[code] = feature = new_item(
            code,
            "feature",
            doc["epic"],
            doc["title"],
            ref=doc.get("ref", code),
            url=place if doc["path"] else status_file,
            closed="done" if doc["status"] == "done" else None,
            landed=doc["status"] in LANDED_STATUS,
            text=doc["outcome"],
            needs=list(doc["needs"]),
            outside=doc["outside"] if waits else "",
            started=doc.get("started", False),
            tracked=bool(doc.get("tasks")),
        )
        for task in doc.get("tasks", []):
            items[task["key"]] = new_item(
                task["key"],
                "task",
                doc["epic"],
                task["title"],
                ref=task["number"],
                url=feature["url"],
                closed="done" if task["done"] else None,
                text=task["text"],
                needs=list(task["needs"]),
                outside=task["outside"] if waits and not task["done"] else "",
                parent=code,
                apps=[task["track"]],
                track=task["track"],
                tick=task["tick"],
                accept=task["accept"],
            )
            feature["parts"].append(task["key"])
        feature["apps"] = [app for app in APPS if any(items[part]["track"] == app for part in feature["parts"])]
    for row in docs["waiting"]:
        features = [code for code in row["features"] if code in items]
        key = row.get("id") or "w" + hashlib.sha1(row["text"].encode()).hexdigest()[:7]
        epics = row.get("epics") or []
        place = f"{url}blob/main/{row['path']}" if row.get("path") else status_file
        items[key] = new_item(
            key,
            "decision" if row["decision"] else "check",
            items[features[0]]["epic"] if features else epics[0] if epics else "00",
            row["title"],
            ref=row.get("id", ""),
            url=place + (f"?plain=1#L{row['line']}" if row.get("line", 1) > 1 else ""),
            text=row["text"] + (f" {row['advice']}" if row["advice"] else ""),
            numbers=row["numbers"],
            decisions=row.get("decisions", []),
            about=features,
        )
        for code in features:
            if not items[code]["issue"] and not items[code]["closed"]:
                items[code]["needs"].append(key)


def add_reviews(items, prs):
    for pr in prs.values():
        if wants_review(pr):
            key = f"r{pr['n']}"
            items[key] = new_item(
                key,
                "review",
                (pr["epics"] or ["00"])[0],
                short_title(pr["title"]),
                ref=f"#{pr['n']}",
                url=pr["url"],
                text=f"By {pr['author']}, {pr['files']} files. Checks pass and it merges cleanly.",
                prs=[pr["n"]],
                apps=pr["apps"],
            )


def link_prs(items, prs, docs):
    """Which pull requests belong to which item, and which of them claim to close it."""
    by_issue = {item["issue"]: item for item in items.values() if item["issue"]}
    for pr in sorted(prs.values(), key=lambda pr: pr["n"]):
        if pr["state"] == "closed":
            continue
        for number in pr["closes"] + pr["mentions"]:
            item = by_issue.get(number)
            if item and pr["n"] not in item["prs"]:
                item["prs"].append(pr["n"])
                if number in pr["closes"]:
                    item["closing"].append(pr["n"])
        for code in pr["features"]:
            if code in items and pr["n"] not in items[code]["prs"]:
                items[code]["prs"].append(pr["n"])
    for code, doc in docs["features"].items():
        for number in doc["prs"]:
            known = prs.get(number)
            if code in items and known and known["state"] != "closed" and number not in items[code]["prs"]:
                items[code]["prs"].append(number)
    for item in items.values():
        for part in item["parts"]:
            item["prs"] += [n for n in items[part]["prs"] if n not in item["prs"]]
        item["prs"].sort()
    for item in items.values():
        if not item["apps"]:
            item["apps"] = apps_of(item, prs) or ([] if item["closed"] else EPIC_APPS.get(item["epic"], []))
    for item in items.values():
        parts = [items[part] for part in item["parts"] if items[part]["closed"] != "dropped"]
        touched = {app for part in [item, *parts] for app in part["apps"]}
        item["apps"] = [app for app in APPS if app in touched]
    for item in items.values():
        for number in item["prs"]:
            if item["epic"] != "00" and item["epic"] not in prs[number]["epics"]:
                prs[number]["epics"].append(item["epic"])
    for item in items.values():
        if item["epic"] == "00" and item.get("numbers"):
            item["epic"] = next((prs[n]["epics"][0] for n in item["numbers"] if n in prs and prs[n]["epics"]), "00")


def link_work(items, prs, work, now):
    """Show what happens on the branch of a task before it has a pull request.

    A branch whose pull request is merged or closed is only left over. Unfinished work that nobody
    touched for a week counts as given up, so that someone else can start.

    The documents name no branch. For their items a branch counts when its name carries the number
    of the feature, or when it ticks a box of it; a ticked box finishes its task, as `Closes #N` does.
    """
    left_over = {pr["head"] for pr in prs.values() if pr["state"] != "open"}
    for item in items.values():
        name = item["branch"] or ("" if item["issue"] else branch_for(item, items, work, left_over))
        found = work.get(name)
        if not found or item["closed"] or name in left_over:
            continue
        finished = item["issue"] in found["closes"] if item["issue"] else item["tick"] in found.get("ticks", [])
        if finished or (found["at"] and minutes_between(found["at"], now) <= FORGOTTEN_MINUTES):
            item["branch"] = name
            item["work"] = {"commits": found["commits"], "last": found["last"], "at": found["at"], "finished": finished}


def branch_for(item, items, work, left_over):
    """The newest branch that is named for this feature, or that ticks this task or one of its tasks."""
    ticks = {item["tick"], *(items[part]["tick"] for part in item["parts"] if part in items)} - {""}
    code = item["id"] if item["kind"] == "feature" else None
    found = [
        (found["at"], name)
        for name, found in work.items()
        if name not in left_over and ((code and feature_of_branch(name) == code) or ticks & set(found.get("ticks", [])))
    ]
    return max(found)[1] if found else ""


def apps_of(item, prs):
    """The apps an item touches: those with at least 3 changed files and 6% of the work."""
    count = {}
    for number in item["prs"]:
        for app, files in prs[number]["appFiles"].items():
            count[app] = count.get(app, 0) + files
    limit = max(3, sum(count.values()) * 0.06)
    return [app for app in APPS if count.get(app, 0) >= limit] or [app for app in APPS if app in count]


# ---------------------------------------------------------------- states


class Rules:
    """Answers questions about one set of items. `cleared` holds items to treat as closed."""

    def __init__(self, items, prs):
        self.items, self.prs = items, prs
        self.gates = {}  # check or decision -> the features it blocks
        for item in items.values():
            for need in item["needs"]:
                if item["kind"] == "feature" and need in items and items[need]["kind"] in ("check", "decision"):
                    self.gates.setdefault(need, []).append(item["id"])

    def done(self, item, cleared=frozenset()):
        return item["closed"] is not None or item["id"] in cleared

    def code_on_main(self, item, cleared=frozenset()):
        """All work of the item is on main. Checks may still be open."""
        if item["landed"]:
            return True
        if not item["issue"]:
            return False
        # A pull request that only mentions a task may be one step of it. One that closes it is all of it.
        proof = item["parts"] or (item["prs"] if item["kind"] == "feature" else item["closing"])
        return (
            bool(proof)
            and all(self.done(self.items[part], cleared) for part in item["parts"])
            and all(self.prs[n]["onMain"] for n in item["prs"])
        )

    def open_gates(self, item, cleared=frozenset()):
        """Checks and decisions that still have to close before the item can."""
        needs = [self.items[need] for need in item["needs"] if need in self.items]
        return [need for need in needs if need["kind"] in ("check", "decision") and not self.done(need, cleared)]

    def finished(self, item, cleared=frozenset()):
        """Everything is done and only the issue itself is still open."""
        return (
            item["kind"] in ("feature", "task", "bug")
            and bool(item["issue"])
            and not self.done(item, cleared)
            and self.code_on_main(item, cleared)
            and not self.open_gates(item, cleared)
        )

    def unmet(self, item, cleared=frozenset()):
        """What has to happen before anyone can work on the item."""
        found = []

        def add(need):
            # A task from the documents is named by its feature: 0202 waits for 0201, not for 1.1 to 1.4.
            mine = item["parent"] or item["id"]
            if need["track"] and need["parent"] in self.items and need["parent"] != mine:
                need = self.items[need["parent"]]
            if need["id"] != item["id"] and need not in found:
                found.append(need)

        def own(target):
            for key in target["needs"]:
                need = self.items.get(key)
                if not need or self.done(need, cleared):
                    continue
                if need["kind"] == "feature" and self.code_on_main(need, cleared):
                    continue
                if need["kind"] == "check" and target["kind"] == "feature":
                    continue  # A check finishes a feature. It does not stop work on it.
                add(need)

        if not item["tracked"]:  # Its tasks say what it waits for: each track builds on other tracks.
            own(item)
        if item["kind"] in ("task", "bug") and item["parent"] in self.items and not item["track"]:
            own(self.items[item["parent"]])
        if item["kind"] == "check":
            for key in self.gates.get(item["id"], []):
                feature = self.items[key]
                if not self.done(feature, cleared) and not self.code_on_main(feature, cleared):
                    add(feature)
        if item["kind"] == "feature" and not found:
            # With tasks, a feature can move as soon as one of them can.
            parts = [self.items[part] for part in item["parts"] if not self.done(self.items[part], cleared)]
            waits = [self.unmet({**part, "parent": None}, cleared) for part in parts]
            if parts and all(waits):
                for need in (need for needs in waits for need in needs):
                    if need["id"] not in item["parts"]:
                        add(need)
        return found

    def progress(self, item):
        """'building' while someone works on it, 'built' when it only has to reach main, else None."""
        parts = [self.items[part] for part in item["parts"]]
        left = [part for part in parts if not self.done(part) and not self.code_on_main(part)]
        steps = [self.progress(part) for part in left]
        if left and all(step == "built" for step in steps):
            return "built"
        moving = [n for n in item["prs"] if carrier(self.prs[n], self.prs)]
        if left:
            # Some boxes ticked on main and some not, with nobody on it, is "partly" (state), not
            # under way: pnpm docs:next calls it active, but nothing moves.
            return "building" if any(steps) or moving or item["work"] else None
        if moving:
            whole = [self.prs[n] for n in moving if n in item["closing"]]
            return "built" if any(complete(pr) and complete(carrier(pr, self.prs)) for pr in whole) else "building"
        if item["work"] and not self.code_on_main(item):
            return "built" if item["work"]["finished"] else "building"
        return None

    def state(self, item, cleared=frozenset()):
        if self.done(item, cleared):
            return "done"
        if item["kind"] == "review":
            return "ready"
        if item["kind"] not in ("check", "decision"):
            progress = self.progress(item)
            if progress:
                return progress
            if self.code_on_main(item, cleared):
                return "check"
        if item["outside"] or self.unmet(item, cleared):
            return "blocked"
        steps = [self.on_main(part, cleared) for part in self.tasks(item)]
        return "partly" if any(steps) and not all(steps) else "ready"

    def tasks(self, item):
        """The tasks of a feature that count: not the ones that were dropped."""
        parts = [self.items[part] for part in item["parts"]]
        return [part for part in parts if part["kind"] in ("task", "bug") and part["closed"] != "dropped"]

    def on_main(self, item, cleared=frozenset()):
        return self.done(item, cleared) or self.code_on_main(item, cleared)

    def sides(self, item):
        """How far the item is in each app: its tasks on main, the ones that move, and all of them.

        A task for two apps counts in both. An item without tasks counts as one, and so does it for
        an app that none of its tasks names. The app is empty for a task that names none.
        """
        found = {}

        def add(apps, part, moving):
            for app in apps:
                side = found.setdefault(app, {"app": app, "main": 0, "moving": 0, "total": 0})
                side["total"] += 1
                if self.on_main(part):
                    side["main"] += 1
                elif moving:
                    side["moving"] += 1

        tasks = self.tasks(item)
        for part in tasks:
            add(part["apps"] or [""], part, self.progress(part))
        rest = [app for app in item["apps"] if app not in found]
        if rest or not tasks:
            add(rest or [""], item, not tasks and self.progress(item))
        return [found[app] for app in [*APPS, ""] if app in found]

    def held_by(self, item):
        """Everything open that cannot start, or cannot finish, before this item is closed."""
        waiting = {}
        for other in self.items.values():
            if self.done(other):
                continue
            for need in other["needs"]:
                waiting.setdefault(need, []).append(other)
        out, queue = [], [item]

        def add(other):
            if other["id"] != item["id"] and other["id"] not in out and not self.done(other):
                out.append(other["id"])
                if not self.code_on_main(other):
                    queue.append(other)

        while queue:
            current = queue.pop(0)
            for other in waiting.get(current["id"], []):
                add(other)
                if current["kind"] != "check":  # What stops a feature stops its tasks too.
                    for part in other["parts"]:
                        add(self.items[part])
            if current["parent"] in self.items:  # A feature cannot finish before its tasks.
                add(self.items[current["parent"]])
        return out

    def frees(self, item, before):
        """What can start or finish the moment this item is closed."""
        cleared = {item["id"]}
        out = []
        for other in (self.items[key] for key in item["held"]):
            after = "done" if self.finished(other, cleared) else self.state(other, cleared)
            if after != before[other["id"]] and after in ("ready", "partly", "done"):
                out.append(other["id"])
        return out

    def finishes(self, item):
        """The features whose issue closes together with this check or decision."""
        cleared = {item["id"]}
        return [key for key in self.gates.get(item["id"], []) if self.finished(self.items[key], cleared)]

    def stays_open(self, item):
        """The other features it blocks, with the number of checks each still needs."""
        cleared = {item["id"]}
        ends = set(self.finishes(item))
        return [
            [key, len(self.open_gates(self.items[key], cleared))]
            for key in self.gates.get(item["id"], [])
            if key not in ends and not self.done(self.items[key])
        ]


def work_out(items, prs):
    """Write every answer the page needs into the items."""
    rules = Rules(items, prs)
    before = {key: rules.state(item) for key, item in items.items()}
    for key, item in items.items():
        opened = before[key] != "done"
        gate = item["kind"] in ("check", "decision")
        item["state"] = before[key]
        item["unmet"] = [need["id"] for need in rules.unmet(item)] if opened else []
        item["gates"] = [need["id"] for need in rules.open_gates(item)] if opened else []
        item["held"] = rules.held_by(item) if opened else []
        item["frees"] = rules.frees(item, before) if opened and item["held"] else []
        item["finished"] = rules.finished(item)
        item["sides"] = [] if gate or item["kind"] == "review" else rules.sides(item)
        item["blocks"] = rules.gates.get(key, []) if gate else []
        item["finishes"] = rules.finishes(item) if gate and opened else []
        item["stays"] = rules.stays_open(item) if gate and opened else []
    return rules


def add_manual_checks(items, docs, url):
    """What a person still has to try on work that is on main. It holds up nothing.

    The checks come from the list of manual checks, and from the open checks that name a feature.
    An open check about an issue that the list has as well is the same check.
    """
    open_checks = [item for item in items.values() if item["kind"] == "check" and item["state"] != "done"]
    for key, item in items.items():
        item["manual"], item["toCheck"] = [], False
        if item["kind"] != "feature":
            continue
        listed = [row for row in docs["manual"] if key in row["features"]]
        known = {number for row in listed for number in row["numbers"]}
        for row in listed:
            link = row["link"]
            if link and "://" not in link:
                link = f"{url}blob/main/{posixpath.normpath('docs/plans/' + link)}"
            item["manual"].append({"title": row["title"], "where": row["where"], "until": row["until"], "url": link, "item": None})
        for check in open_checks:
            named = key in check["blocks"] or key in check.get("about", [])
            if named and not known & {check["issue"], *check.get("numbers", [])}:
                item["manual"].append({"title": check["title"], "where": "", "until": "", "url": check["url"], "item": check["id"]})
        merged = item["state"] in ("check", "done") or any(side["main"] for side in item["sides"])
        item["toCheck"] = merged and (item["state"] == "check" or bool(item["manual"]))


# ---------------------------------------------------------------- what does not add up


def faults(items, prs, issues, branches, docs, url, now):
    """Places where GitHub, the plan and main disagree. `now` is an ISO time in UTC."""
    out = []

    def add(key, title, text, fix, links, item=None, pulls=(), close=None):
        out.append(
            {
                "id": key,
                "title": title,
                "text": text,
                "fix": fix,
                "links": links,
                "item": item,
                "epic": items[item]["epic"] if item else "00",
                "prs": list(pulls),
                "close": close,
            }
        )

    def owner(numbers):
        for number in numbers:
            for item in items.values():
                if number in item["prs"] and item["kind"] != "review":
                    return item["id"]
        return None

    def pull(number):
        return [f"#{number}", f"{url}pull/{number}"]

    def several(count, one, many):
        return one if count == 1 else many

    carried, lost = {}, []
    for pr in sorted(prs.values(), key=lambda pr: pr["n"]):
        if pr["state"] == "merged" and not pr["onMain"]:
            above = carrier(pr, prs)
            if above:
                carried.setdefault(above["n"], []).append(pr["n"])
            else:
                lost.append(pr)
    for pr in lost:
        add(
            f"lost-{pr['n']}",
            f"#{pr['n']} is merged, but its code is not on main",
            f"“{pr['title']}” went into {pr['base']} after that branch had landed.",
            f"Bring it to main in a new pull request. If another one already did, put the label recovered on #{pr['n']}.",
            [pull(pr["n"])],
            owner([pr["n"]]),
            [pr["n"]],
        )
    for number, inside in carried.items():
        count = len(inside)
        add(
            f"carried-{number}",
            f"{count} merged pull {several(count, 'request is', 'requests are')} not on main",
            f"{', '.join(f'#{n}' for n in inside)} went into the branch of #{number}, which is still open.",
            f"{several(count, 'It lands', 'They land')} when #{number} merges.",
            [pull(n) for n in [number, *inside]],
            owner([number, *inside]),
            [number, *inside],
        )
    for pr in sorted(prs.values(), key=lambda pr: pr["n"]):
        quiet = not pr["checks"] and minutes_between(pr["updated"], now) > 15
        if HAS_CI and pr["state"] == "open" and not pr["draft"] and quiet:
            add(
                f"unchecked-{pr['n']}",
                f"#{pr['n']} is open with no checks at all",
                f"{pr['files']} files changed, and nothing has tested them."
                + (" It conflicts with main, and CI does not start then." if pr["conflict"] else ""),
                "Rebase it on main so the checks can start." if pr["conflict"] else "Push a commit to start the checks.",
                [pull(pr["n"])],
                owner([pr["n"]]),
                [pr["n"]],
            )
    for branch in branches:
        if minutes_between(branch["updated"], now) > FORGOTTEN_MINUTES:
            count = branch["ahead"]
            code = feature_of_branch(branch["name"])
            add(
                f"branch-{branch['name'].replace('/', '~')}",
                f"{count} {several(count, 'commit', 'commits')} with no pull request",
                f"{branch['name']} was last touched on {day(branch['updated'])}.",
                "Open a pull request or delete the branch.",
                [["Open the branch", f"{url}tree/{branch['name']}"]],
                code if code in items else None,
            )
    for item in items.values():
        if item["finished"]:
            add(
                f"finished-{item['id']}",
                f"{item['title']} is finished, but its issue is open",
                "Its code is on main and nothing it needs is left.",
                "Close the issue.",
                [[f"#{item['issue']}", item["url"]], *[pull(n) for n in item["prs"][-4:]]],
                item["id"],
                item["prs"][-6:],
                item["issue"],
            )
        for need in item["needs"]:
            if not item["closed"] and need in items and items[need]["closed"] == "dropped":
                add(
                    f"dropped-{item['id']}-{need}",
                    f"{item['title']} needs something that was dropped",
                    f"“{items[need]['title']}” was closed as not planned.",
                    "Remove the link, or reopen what it needs.",
                    [[f"#{item['issue']}", item["url"]], [f"#{items[need]['issue']}", items[need]["url"]]],
                    item["id"],
                )
        doc = docs["features"].get(item["id"])
        if doc and item["issue"] and doc["status"]:
            says_done = doc["status"] == "done"
            if says_done != (item["closed"] == "done"):
                add(
                    f"status-{item['id']}",
                    f"Two answers about {item['title']}",
                    f"{doc['path']} says {doc['status']}. The issue is {'closed' if item['closed'] else 'open'}.",
                    "Correct the one that is wrong.",
                    [[f"#{item['issue']}", item["url"]], ["The tasks", f"{url}blob/main/{doc['path']}"]],
                    item["id"],
                )
    return out


def minutes_between(earlier, later):
    from datetime import datetime

    def read(text):
        return datetime.fromisoformat(text.replace("Z", "+00:00"))

    return (read(later) - read(earlier)).total_seconds() / 60


def day(text):
    from datetime import datetime

    moment = datetime.fromisoformat(text.replace("Z", "+00:00"))
    return f"{moment.day} {moment:%B}"
