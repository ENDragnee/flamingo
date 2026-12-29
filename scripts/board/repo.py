"""What git and the documents on main say. Reads files from `origin/main`, never from this checkout."""

import io
import json
import re
import shutil
import subprocess
import tarfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath

import github

HERE = Path(__file__).resolve().parent
MAIN = "origin/main"
# Which track a changed file belongs to (docs/README.md, "Tracking features"). The first match counts.
APP_PATHS = {
    "packages/ui/": "frontend",
    "packages/testing/": "shared",
    "packages/typescript-config/": "shared",
    "packages/": "backend",
    "apps/web/src/app/api/": "backend",
    "apps/web/src/server/": "backend",
    "apps/web/src/": "frontend",
    "apps/web/tests/": "shared",
    "tests/": "shared",
}
SERVED = ("docs", "openspec")
# Served on the second origin, where their script cannot reach the board (server.py). None yet.
PROTOTYPE_DIRS = ()
STATUS_FILE = "STATUS.md"
# What scripts/docs reads (lib.mjs, collect), copied from main so that it reads main and not this checkout.
DOCS_TREE = ("STATUS.md", "docs/decisions", "docs/architecture", "openspec/changes")
CLI = HERE.parent / "docs" / "cli.mjs"


def git(*args, timeout=60):
    done = subprocess.run(["git", "-C", str(HERE), *args], capture_output=True, text=True, timeout=timeout)
    return done.stdout if done.returncode == 0 else ""


def fetch():
    """Bring remote branches up to date. Never prunes: other worktrees share these references."""
    git("fetch", "--quiet", "origin", timeout=120)
    return git("rev-parse", MAIN).strip()


def read_file(path, served=SERVED):
    """One file from main, as bytes. None when the path leaves docs/ and openspec/ or is missing."""
    parts = PurePosixPath(path).parts
    if not parts or parts[0] not in served or ".." in parts:
        return None
    done = subprocess.run(["git", "-C", str(HERE), "cat-file", "blob", f"{MAIN}:{path}"], capture_output=True)
    return done.stdout if done.returncode == 0 else None


def read_texts(paths):
    """Many files from main in one git call."""
    done = subprocess.run(
        ["git", "-C", str(HERE), "cat-file", "--batch"],
        input="".join(f"{MAIN}:{path}\n" for path in paths).encode(),
        capture_output=True,
    ).stdout
    texts, at = {}, 0
    for path in paths:
        end = done.index(b"\n", at)
        head = done[at:end].split()
        at = end + 1
        if head[-1] == b"missing":
            continue
        size = int(head[-1])
        texts[path] = done[at : at + size].decode("utf-8", "replace")
        at += size + 1
    return texts


# ---------------------------------------------------------------- work that has no pull request yet


def list_branches():
    """Every branch on this computer and on GitHub as git knows it now. Takes about 50 ms."""
    found = {}
    # A local branch comes last and wins: it is newer than what was pushed from here.
    form = "%(refname)%00%(objectname)%00%(worktreepath)"
    for line in git("for-each-ref", f"--format={form}", "refs/remotes/origin", "refs/heads").splitlines():
        ref, oid, folder = line.split("\0")
        _, place, name = ref.split("/", 2)
        if place == "remotes":
            name = name.removeprefix("origin/")
        found[name] = {"ref": ref, "oid": oid, "open": bool(folder)}
    return found


def read_work(names, seen):
    """What git shows on the branches with these names, or on every branch when `names` is None.
    `seen` keeps what was read, until a branch moves.

    A branch counts from its first commit, or as soon as a worktree has it checked out.
    """
    main = git("rev-parse", MAIN).strip()
    branches = list_branches()
    out = {}
    wanted = branches.keys() - {"main", "HEAD"} if names is None else names & branches.keys()
    for name in sorted(wanted):
        branch = branches[name]
        key = (main, branch["ref"], branch["oid"])
        if key not in seen:
            seen[key] = read_commits(branch)
        work = seen[key]
        if work["commits"] or branch["open"]:
            out[name] = work
    return out


def read_commits(branch):
    log = git("log", "--no-merges", "--format=%cI%x00%s%x00%B%x1e", f"{MAIN}..{branch['oid']}")
    commits = [entry.strip().split("\0") for entry in log.split("\x1e") if entry.strip()]
    # Without a commit, the time comes from git's own note of when the branch was made or last moved.
    moved = re.search(r"@\{(.+)\}", git("reflog", "show", "-1", "--date=iso-strict", "--format=%gd", branch["ref"], "--"))
    text = "\n".join(body for _, _, body in commits)
    return {
        "commits": len(commits),
        "last": commits[0][1] if commits else "",
        "at": commits[0][0] if commits else moved[1] if moved else "",
        "closes": sorted({int(number) for number in github.CLOSES.findall(text)}),
        "ticks": ticked_on(branch["oid"]) if commits else [],
    }


def ticked_on(oid):
    """The tasks a branch ticks in a tasks.md, as 'change:number'. A ticked box is Flamingo's `Closes #N`."""
    diff = git("diff", "--unified=0", "--no-renames", f"{MAIN}...{oid}", "--", ":/openspec/changes")
    found, change = set(), None
    for line in diff.splitlines():
        if line.startswith("+++ "):
            place = re.match(r"\+\+\+ b/openspec/changes/(?:archive/)?([^/]+)/tasks\.md$", line)
            change = change_name(place[1]) if place else None
        elif change and (box := re.match(r"\+- \[x\] (\d+\.\d+) ", line)):
            found.add(f"{change}:{box[1]}")
    return sorted(found)


def change_name(folder):
    """An archived change keeps its name behind the date: 2026-12-26-add-staff-access."""
    return re.sub(r"^\d{4}-\d\d-\d\d-", "", folder)


# ---------------------------------------------------------------- pull requests


def place_prs(prs, cache):
    """Add to each pull request whether its code is on main, and which apps it touches."""
    on_main = set(git("rev-list", MAIN).split())
    subjects = None
    todo = [pr for pr in prs.values() if pr["state"] != "closed" and str(pr["n"]) not in cache]
    todo += [pr for pr in prs.values() if pr["state"] == "open" and str(pr["n"]) in cache]
    with ThreadPoolExecutor(8) as pool:
        for pr, seen in zip(todo, pool.map(changed_files, todo)):
            if pr["state"] == "merged":
                cache[str(pr["n"])] = seen
            pr["files"], pr["appFiles"] = seen["files"], seen["apps"]
    for pr in prs.values():
        if pr["state"] == "closed":
            pr.update(files=0, appFiles={}, apps=[], onMain=False)
            continue
        if pr["state"] == "merged":
            seen = cache[str(pr["n"])]
            pr["files"], pr["appFiles"] = seen["files"], seen["apps"]
        pr["apps"] = [app for app in dict.fromkeys(APP_PATHS.values()) if pr["appFiles"].get(app)]
        pr["onMain"] = pr["state"] == "merged" and (pr["oid"] in on_main or "recovered" in pr["labels"])
        if pr["state"] == "merged" and not pr["onMain"]:
            if subjects is None:
                subjects = set(git("log", "--no-merges", "--format=%s", MAIN).splitlines())
            pr["onMain"] = landed_another_way(pr["oid"], subjects)


def changed_files(pr):
    if pr["state"] == "merged":
        names = git("diff", "--name-only", f"{pr['oid']}^1", pr["oid"])
    else:
        names = git("diff", "--name-only", f"origin/{pr['base']}...origin/{pr['head']}")
    apps = {}
    for name in names.splitlines():
        app = next((app for prefix, app in APP_PATHS.items() if name.startswith(prefix)), None)
        if app:
            apps[app] = apps.get(app, 0) + 1
    return {"files": len(names.splitlines()), "apps": apps}


def landed_another_way(merge, subjects):
    """A merge can miss main while its commits reach it: with the branch below, or in a new pull request.

    True when every commit is on main itself, as the same patch, or under the same subject line.
    """
    missing = [line[2:] for line in git("cherry", MAIN, merge, f"{merge}^1").splitlines() if line.startswith("+")]
    if not missing:
        return bool(git("cat-file", "-t", merge))
    return all(git("log", "-1", "--format=%s", commit).strip() in subjects for commit in missing)


def count_ahead(branches):
    """Keep the branches that hold commits whose patch is not on main."""
    out = []
    for branch in branches:
        ahead = sum(line.startswith("+") for line in git("cherry", MAIN, branch["oid"]).splitlines())
        if ahead:
            out.append({**branch, "ahead": ahead})
    return out


# ---------------------------------------------------------------- documents
#
# scripts/docs parses the documents, the same code as `pnpm docs:next`, so the two never disagree.
# This part only turns its export into what the board draws (docs/architecture/ARCH-010, §2).

# A track builds on these tasks of what it depends on (scripts/docs/graph.mjs, NEEDED): backend on
# backend tasks, frontend on backend and frontend ones. A shared task is in both views.
NEEDED = {
    "backend": lambda task: task["track"] == "backend",
    "frontend": lambda task: task["track"] != "shared",
    "shared": lambda task: task["track"] != "shared",
}
# Prototypes by epic, as [title, path] under PROTOTYPE_DIRS. None yet.
PROTOTYPES = {}


def plain(text):
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    return re.sub(r"\s+", " ", re.sub(r"`|\*\*", "", text)).strip()


def table_rows(text, title):
    """Rows of the first table under a heading, as dicts by column name."""
    part = re.search(rf"^#+ [\d. ]*{title}.*?$(.*?)(?=^##+ |\Z)", text, re.S | re.M)
    lines = [line for line in (part[1] if part else "").splitlines() if line.startswith("|")]
    if len(lines) < 3:
        return []
    cells = lambda line: [cell.strip() for cell in re.split(r"(?<!\\)\|", line.strip().strip("|"))]
    names = cells(lines[0])
    return [dict(zip(names, cells(line))) for line in lines[2:]]


def short_name(title):
    """'Roles and authorization (staff-access)' reads 'Roles and authorization'."""
    return re.split(r"\s+\(|;|\s+—\s+", plain(title))[0].strip()


def question_title(text):
    """The first clause of a long cell, for a table row."""
    text = plain(text)
    clause = re.split(r"(?<=.{24})(?:\s\(|:\s|;\s|\.\s|(?<=\?)\s)", text + " ")[0].strip(" .")
    clause = clause if len(clause) <= 96 else clause[:94].rsplit(" ", 1)[0] + "…"
    return clause[:1].upper() + clause[1:]


def task_title(text):
    """A task up to its check: 'Add the page; verify it in Playwright' reads 'Add the page'."""
    first = re.split(r";\s+(?=verify\b)|\.\s+(?=Verify\b)", plain(text))[0].strip(" .")
    return first if len(first) <= 96 else first[:94].rsplit(" ", 1)[0] + "…"


def checks_of(text):
    """What a task names as its check: everything from 'verify'."""
    found = re.search(r"(?:;\s+|\.\s+)([Vv]erify\b.+)$", plain(text))
    return [found[1][:1].upper() + found[1][1:].rstrip(".")] if found else []


def code_of(id):
    """FEATURE-0103 is item 0103 on the board, and EPIC-01 is epic 01."""
    return re.sub(r"^(?:FEATURE|EPIC)-", "", id)


def task_key(feature, number):
    """Task 3.12 of FEATURE-0103 is item 0103.12."""
    return f"{code_of(feature)}.{number.split('.')[1]}"


def change_title(change):
    """add-staff-access reads 'Staff access'."""
    return change.removeprefix("add-").replace("-", " ").capitalize()


def numbered(id):
    """Sorts EPIC-01/D2 before EPIC-01/D10."""
    return [int(part) if part.isdigit() else part for part in re.split(r"(\d+)", id)]


def copy_main(paths):
    """The documents on main, in .cache/main, for scripts/docs to read as if they were a checkout."""
    present = [path for path in paths if git("ls-tree", "--full-tree", "--name-only", MAIN, "--", path).strip()]
    folder, fresh = HERE / ".cache" / "main", HERE / ".cache" / "main.new"
    shutil.rmtree(fresh, ignore_errors=True)
    fresh.mkdir(parents=True)
    if present:
        top = git("rev-parse", "--show-toplevel").strip()  # git archive takes paths from where it runs.
        done = subprocess.run(["git", "-C", top, "archive", "--format=tar", MAIN, "--", *present], capture_output=True)
        if done.returncode:
            raise RuntimeError(f"git archive failed: {done.stderr.decode(errors='replace').strip()[:300]}")
        safe = {"filter": "data"} if hasattr(tarfile, "data_filter") else {}
        with tarfile.open(fileobj=io.BytesIO(done.stdout)) as tar:
            tar.extractall(fresh, **safe)
    shutil.rmtree(folder, ignore_errors=True)
    fresh.replace(folder)
    return folder


def export_docs(folder):
    """What scripts/docs finds in a folder: `node scripts/docs/cli.mjs json --root <folder>`."""
    done = subprocess.run(
        ["node", str(CLI), "json", "--root", str(folder)], capture_output=True, text=True, timeout=120
    )
    if done.returncode:
        raise RuntimeError(f"scripts/docs could not read the documents: {done.stderr.strip()[:300]}")
    return json.loads(done.stdout)


def read_docs():
    """Epics, features with their tasks, decisions and open questions, as the documents on main describe them."""
    names = git("ls-tree", "-r", "--full-tree", "--name-only", MAIN, *SERVED, *PROTOTYPE_DIRS).splitlines()
    folder = copy_main(DOCS_TREE)
    texts = {}
    for file in (folder / STATUS_FILE, *folder.glob("openspec/changes/**/proposal.md")):
        if file.is_file():
            texts[file.relative_to(folder).as_posix()] = file.read_text(errors="replace")
    return build_docs(export_docs(folder), texts, set(names))


def build_docs(exported, texts, names):
    """Pure: the board's view of what scripts/docs exported. `texts` holds STATUS.md and the proposals."""
    entries = exported["entries"]
    nodes = {node["id"]: node for node in exported["graph"]}
    decisions = read_decisions(entries)
    return {
        "epics": read_epics(entries, nodes, texts, names),
        "features": read_features(entries, nodes, decisions, names),
        "waiting": read_waiting(entries, decisions, texts.get(STATUS_FILE, "")),
        # Flamingo keeps no list of manual checks; the open checks that name a feature
        # still count (rules.add_manual_checks).
        "manual": [],
        "decisions": len(decisions),
        "problems": exported.get("problems", []),
    }


def read_decisions(entries):
    """DEC records and the decisions of each design.md, by ID. `mark` is how the heading of each begins."""
    found = {}
    for entry in entries:
        if entry["kind"] == "DEC":
            found[entry["id"]] = {
                "id": entry["id"],
                "title": plain(entry["title"]),
                "date": entry["data"].get("date", ""),
                "path": entry["file"],
                "mark": entry["id"],
                "status": entry["status"],
                "epics": [code_of(epic) for epic in entry["data"].get("epics", [])],
            }
        elif entry["kind"] == "DESIGN":
            found[entry["id"]] = {
                "id": entry["id"],
                "title": plain(entry["title"]),
                "date": "",
                "path": entry["file"],
                "mark": entry["heading"].split(" ")[0],
                "status": "",
                "epics": [code_of(entry["epic"])],
            }
    return found


def cited(text, epic):
    """The decisions a text cites: DEC-NNNN, EPIC-NN/Dn, and 'design.md Dn' of its own epic."""
    found = set(re.findall(r"\b(DEC-\d{4}|EPIC-\d\d/D\d+)\b", text))
    found |= {f"{epic}/{number}" for number in re.findall(r"design\.md,? (D\d+)\b", text)}
    return found


def waits_for(node, nodes, track=None):
    """What a feature waits for (no track), or a task of that track: keys of items, and the rest in words.

    A feature waits for whole features, also every feature of an epic it inherits. A task waits for the
    tasks its track builds on, as `pnpm docs:next --track` counts them (docs/README.md, "Tracking features").
    """
    keys, words = [], []
    for need in [*node["inherited"], *node["depends"]]:
        target = nodes.get(need["id"])
        if not target:
            words.append(f"{need['id']}, which does not exist")
        elif target["kind"] == "EPIC" and target["state"] == "done":
            continue  # An archived epic counts as done, even with a box left open.
        elif need["tasks"] and target["kind"] == "FEATURE":
            keys += [code_of(target["id"]) if track is None else task_key(target["id"], n) for n in need["tasks"]]
        elif need["tasks"] or (target["kind"] == "EPIC" and not target["features"]):
            words.append(f"{target['id']}, which has no tasks yet")
        else:
            for feature in target["features"] if target["kind"] == "EPIC" else [target["id"]]:
                tasks = nodes[feature]["tasks"]
                if track is None:
                    keys.append(code_of(feature))
                elif track == "all" and not tasks:
                    words.append(f"{feature}, which has no tasks yet")
                else:
                    keys += [task_key(feature, task["number"]) for task in tasks if NEEDED.get(track, bool)(task)]
    return list(dict.fromkeys(keys)), ", ".join(dict.fromkeys(words))


def read_features(entries, nodes, decisions, names):
    epics = {entry["id"]: entry for entry in entries if entry["kind"] == "EPIC"}
    titles = {entry["id"]: plain(entry["title"]) for entry in entries if entry["kind"] == "ARCH"}
    files = {entry["id"]: entry["file"] for entry in entries if entry["kind"] == "ARCH"}
    out = {}
    for entry in entries:
        if entry["kind"] != "FEATURE":
            continue
        node, epic = nodes[entry["id"]], epics[entry["epic"]]
        done = node["state"] == "done"
        change = change_name(epic["change"])
        text = "\n".join([entry["intro"], *(task["text"] for task in entry["tasks"])])
        needs, outside = waits_for(node, nodes)
        tasks = []
        for task in entry["tasks"]:
            track = task["track"] or "shared"
            keys, words = waits_for(node, nodes, track)
            tasks.append(
                {
                    "key": task_key(entry["id"], task["number"]),
                    "number": task["number"],
                    "done": task["done"] or done,
                    "track": track,
                    "title": task_title(task["text"]),
                    "text": plain(task["text"]),
                    "accept": checks_of(task["text"]),
                    "tick": f"{change}:{task['number']}",
                    "needs": keys,
                    "outside": words,
                }
            )
        mine = sorted((id for id in cited(text, entry["epic"]) if id in decisions), key=numbered)
        out[code_of(entry["id"])] = {
            "ref": entry["id"],
            "title": short_name(entry["title"]),
            "epic": code_of(entry["epic"]),
            "status": "done" if done else "planned",
            "started": node["state"] == "active",
            "needs": [need for need in needs if need != code_of(entry["id"])],
            "outside": outside,
            "prs": [],
            "path": entry["file"],
            "anchor": entry["anchor"],
            "outcome": plain(re.sub(r"^Depends on:.*$", "", entry["intro"], flags=re.M)),
            "accept": [],
            "tasks": tasks,
            "decisions": [{key: decisions[d][key] for key in ("id", "title", "date", "path", "mark")} for d in mine],
            "artifacts": artifacts_of(entry, epic, text, names, titles, files),
        }
    return out


def artifacts_of(entry, epic, text, names, titles, files):
    """Its tasks, the spec of each capability its title names, and the design it cites."""
    folder = epic["file"].rsplit("/", 1)[0]
    out = [["plan", "Tasks", entry["file"], entry["anchor"]]]
    found = re.search(r"\(([a-z][\w, -]*)\)\s*$", entry["title"])
    for capability in re.split(r",\s*", found[1]) if found else []:
        spec = f"{folder}/specs/{capability}/spec.md"
        if spec in names:
            out.append(["spec", change_title(capability), spec])
    for arch in dict.fromkeys(re.findall(r"\bARCH-\d{3}\b", text)):
        if arch in files:
            out.append(["design", f"{arch} {titles[arch]}", files[arch]])
    if f"{folder}/design.md" in names:
        out.append(["design", "Epic design", f"{folder}/design.md"])
    return out


def read_epics(entries, nodes, texts, names):
    out = {}
    for entry in entries:
        if entry["kind"] != "EPIC":
            continue
        code, change = code_of(entry["id"]), change_name(entry["change"])
        folder = entry["file"].rsplit("/", 1)[0]
        why = re.search(r"^## Why\s*\n+(.+?)(?:\n\n|\Z)", texts.get(f"{folder}/proposal.md", ""), re.S | re.M)
        plans = [["plan", "Epic", entry["file"]], ["plan", "Proposal", f"{folder}/proposal.md"]]
        plans += [["plan", "Tasks", f"{folder}/tasks.md"], ["design", "Epic design", f"{folder}/design.md"]]
        specs = sorted(name for name in names if re.fullmatch(rf"{re.escape(folder)}/specs/[^/]+/spec\.md", name))
        out[code] = {
            "name": change_title(change),
            "full": plain(entry["title"]),
            "summary": plain(why[1])[:360] if why else "",
            "change": change,
            "state": nodes[entry["id"]]["state"],
            "needs": [code_of(need["id"]) for need in entry["depends"] if need["id"].startswith("EPIC-")],
            "artifacts": [item for item in plans if item[2] in names]
            + [["spec", change_title(spec.split("/")[-2]), spec] for spec in specs]
            + [["prototype", *item] for item in PROTOTYPES.get(code, []) if item[1] in names],
        }
    return dict(sorted(out.items()))


def read_waiting(entries, decisions, status):
    """Open questions in STATUS.md and proposed DEC records: decisions that wait for the user.

    Neither blocks a feature: only `Depends on:` lines do, so the board agrees with `pnpm docs:next`.
    """
    rows = {plain(row.get("ID", "")): row for row in table_rows(status, "Open questions")}
    out = []
    for entry in entries:
        if entry["kind"] == "Q":
            row = rows.get(entry["id"], {})
            note = plain(row.get("Proposed answer or note", "")).strip(" —")
            out.append(
                {
                    "id": entry["id"],
                    "title": question_title(entry["title"]),
                    "text": plain(entry["title"]),
                    "advice": f"Proposed: {note[:1].lower() + note[1:]}." if note else "",
                    "decision": True,
                    "features": [],
                    "epics": [code_of(epic) for epic in re.findall(r"EPIC-\d\d", row.get("Epics", ""))],
                    "numbers": [],
                    "path": entry["file"],
                    "line": entry["line"],
                    "decisions": [],
                }
            )
        elif entry["kind"] == "DEC" and entry["status"] == "proposed":
            decision = decisions[entry["id"]]
            out.append(
                {
                    "id": entry["id"],
                    "title": decision["title"],
                    "text": f"{entry['id']} is proposed. Accept it, or say what to change.",
                    "advice": "",
                    "decision": True,
                    "features": [],
                    "epics": decision["epics"],
                    "numbers": [],
                    "path": entry["file"],
                    "line": 1,
                    "decisions": [{key: decision[key] for key in ("id", "title", "date", "path", "mark")}],
                }
            )
    return out



def load_cache(name, fallback):
    try:
        return json.loads((HERE / ".cache" / name).read_text())
    except (OSError, ValueError):
        return fallback


def save_cache(name, value):
    folder = HERE / ".cache"
    folder.mkdir(exist_ok=True)
    fresh = folder / f"{name}.new"
    fresh.write_text(json.dumps(value, ensure_ascii=False))
    fresh.replace(folder / name)
