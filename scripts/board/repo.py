"""What git and the documents on main say. Reads files from `origin/main`, never from this checkout."""

import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath

import github

HERE = Path(__file__).resolve().parent
MAIN = "origin/main"
APP_PATHS = {
    "apps/video/web/": "web",
    "apps/video/mobile/": "mobile",
    "apps/video/dashboard/": "dashboard",
    "apps/video/api/": "api",
    "apps/workflows/": "workflow",
}
SERVED = ("docs", "idea-boards")
STATUS_FILE = "PROJECT_STATUS.md"
ROADMAP = "docs/plans/epics/08-mobile-app/roadmap.md"


def git(*args, timeout=60):
    done = subprocess.run(["git", "-C", str(HERE), *args], capture_output=True, text=True, timeout=timeout)
    return done.stdout if done.returncode == 0 else ""


def fetch():
    """Bring remote branches up to date. Never prunes: other worktrees share these references."""
    git("fetch", "--quiet", "origin", timeout=120)
    return git("rev-parse", MAIN).strip()


def read_file(path):
    """One file from main, as bytes. None when the path leaves docs/ and idea-boards/ or is missing."""
    parts = PurePosixPath(path).parts
    if not parts or parts[0] not in SERVED or ".." in parts:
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
    """What git shows on the branches with these names. `seen` keeps what was read, until a branch moves.

    A branch counts from its first commit, or as soon as a worktree has it checked out.
    """
    main = git("rev-parse", MAIN).strip()
    branches = list_branches()
    out = {}
    for name in sorted(names & branches.keys()):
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
    }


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
        pr["apps"] = [app for app in APP_PATHS.values() if pr["appFiles"].get(app)]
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
        for prefix, app in APP_PATHS.items():
            if name.startswith(prefix):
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


def plain(text):
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    return re.sub(r"\s+", " ", re.sub(r"`|\*\*|\$\\rightarrow\$", "", text)).strip()


def heading(text, fallback=""):
    found = re.search(r"^# (.+)$", text, re.M)
    return plain(found[1]) if found else fallback


def table_rows(text, title):
    """Rows of the first table under a heading, as dicts by column name."""
    part = re.search(rf"^##+ [\d. ]*{title}.*?$(.*?)(?=^##+ |\Z)", text, re.S | re.M)
    lines = [line for line in (part[1] if part else "").splitlines() if line.startswith("|")]
    if len(lines) < 3:
        return []
    cells = lambda line: [cell.strip() for cell in re.split(r"(?<!\\)\|", line.strip().strip("|"))]
    names = cells(lines[0])
    return [dict(zip(names, cells(line))) for line in lines[2:]]


def number_range(text, pattern, gap=20):
    """'#277–#281' and 'FEATURE-0806 – FEATURE-0813' stand for everything between the two."""
    found = {int(n) for n in re.findall(pattern + r"(\d+)", text)}
    for first, last in re.findall(pattern + r"(\d+)[^#|]{0,70}?–\s*\[?" + pattern + r"(\d+)", text):
        if 0 < int(last) - int(first) < gap:
            found |= set(range(int(first), int(last) + 1))
    return found


def features_in(text):
    return [f"{n:04d}" for n in sorted(number_range(text, "FEATURE-"))]


def outside_of(text):
    """What is left of a 'Depends on' cell without features, epics and decisions."""
    text = re.sub(r"\(?\b(?:FEATURE|EPIC|DEC)-\d+\)?", "", plain(text))
    parts = [part.strip(" –—-") for part in re.split(r",(?![^(]*\))", text)]
    return ", ".join(part for part in parts if re.search(r"\w", part))


def short_name(title):
    return re.split(r"\s+\(|;|\s+—\s+", plain(title))[0].strip()


def question_title(text):
    """The first clause of a long cell, for a table row."""
    text = re.sub(r"^#\d+ merged on [\d-]+:\s*", "", plain(text))
    clause = re.split(r"(?<=.{24})(?:\s\(|:\s|;\s|\.\s|(?<=\?)\s)", text + " ")[0].strip(" .")
    clause = clause if len(clause) <= 96 else clause[:94].rsplit(" ", 1)[0] + "…"
    return clause[:1].upper() + clause[1:]


def read_docs():
    """Epics, features, decisions and open questions, as the documents on main describe them."""
    names = git("ls-tree", "-r", "--full-tree", "--name-only", MAIN, "docs", "idea-boards").splitlines()
    wanted = re.compile(r"docs/(plans/epics/.*|.*/decisions|responses/\d.*|features/.*README|cross-cutting/.*README)\.md$")
    texts = read_texts([STATUS_FILE, *filter(wanted.match, names)])
    status = texts.get(STATUS_FILE, "")
    decisions = read_decisions(texts)
    features = read_features(texts, status, decisions, set(names))
    epics = read_epics(texts, status, names)
    for feature in features.values():
        epics.setdefault(feature["epic"], {"name": f"Epic {feature['epic']}", "summary": "", "artifacts": [], "full": ""})
    return {"epics": epics, "features": features, "waiting": read_waiting(status), "decisions": len(decisions)}


def read_decisions(texts):
    found = {}
    for path, text in texts.items():
        if not path.endswith("decisions.md"):
            continue
        parts = re.split(r"^#{2,4} (DEC-\d{4})\s*[·:—-]\s*(.+)$", text, flags=re.M)
        for code, title, body in zip(parts[1::3], parts[2::3], parts[3::3]):
            field = lambda name: (re.search(rf"\*\*{name}:\*\*\s*([^·\n]+)", body) or ["", ""])[1].strip()
            found[code] = {
                "id": code,
                "title": plain(title),
                "date": field("Date"),
                "path": path,
                "features": re.findall(r"FEATURE-(\d{4})", field("Features")),
            }
    return found


def read_features(texts, status, decisions, names):
    rows = {}
    for row in table_rows(status, "Active Features"):
        code = re.search(r"(?:FEATURE-)?([A-Z\d-]+)", plain(row["ID"]))[1]
        rows[code] = {
            "title": short_name(row["Feature"]),
            "epic": (re.search(r"EPIC-(\d\d)", row["Epic"]) or [None, code[:2] if code[:2].isdigit() else "00"])[1],
            "status": plain(row["Status"]),
            "depends": row["Depends on"],
            "raw": " ".join(row.values()),
        }
    for row in table_rows(texts.get(ROADMAP, ""), "Feature register"):
        code = row["Feature"].removeprefix("FEATURE-")
        if code not in rows:
            rows[code] = {"title": row["Title"], "epic": "08", "status": row["Status"], "depends": row["Depends on"], "raw": ""}
    waiting = " ".join(row.get("Blocks", "") for row in table_rows(status, "Waiting on the User"))
    files = {}
    for path, text in texts.items():
        found = re.match(r"docs/plans/epics/(\d\d)-[^/]+/features/(\d+)-", path)
        if found:
            files[found[2] if len(found[2]) == 4 else found[1] + found[2]] = (path, text, found[1])
    epic_status = {
        plain(row["ID"])[-2:]: plain(row["Status"]) for row in table_rows(status, "Epics Directory") if "ID" in row
    }
    for code, (path, text, epic) in files.items():
        if code not in rows:
            title = re.sub(r"^FEATURE-\d+\s*[·:—-]\s*", "", heading(text, code))
            state = "done" if epic_status.get(epic) == "done" or "built in Response" in heading(text) else "planned"
            if state == "done" and f"FEATURE-{code}" in waiting:
                state = "in-qa"
            rows[code] = {"title": short_name(title), "epic": epic, "status": state, "depends": "", "raw": ""}
    for path, text in texts.items():  # The first epics only name their features.
        if path.endswith("/epic.md"):
            for slug, code in re.findall(r"`features/\d+-([\w-]+)\.md` \(FEATURE-(\d{4})\)", text):
                epic = path.split("/")[3][:2]
                done = "done" if epic_status.get(epic) == "done" else "planned"
                title = slug.replace("-", " ").capitalize()
                rows.setdefault(code, {"title": title, "epic": epic, "status": done, "depends": "", "raw": ""})
    answers = {}
    for path in texts:
        found = re.match(r"docs/responses/(\d+)", path)
        if found:
            answers[found[1].zfill(4)] = path
    out = {}
    for code, row in rows.items():
        path, text, _ = files.get(code, ("", "", ""))
        built = " ".join(re.findall(r"\*\*(?:Built in|PRs?|Shipped in)[^*]*:\*\*(.+)", text))
        mine = {f"DEC-{n:04d}" for n in number_range(row["raw"], "DEC-")} | set(re.findall(r"^\| (DEC-\d{4})", text, re.M))
        mine |= {key for key, decision in decisions.items() if code in decision["features"]}
        outcome = re.search(r"\*\*Outcome:\*\*\s*(.+)", text)
        out[code] = {
            "title": row["title"],
            "epic": row["epic"],
            "status": row["status"],
            "needs": [need for need in features_in(row["depends"]) if need != code],
            "outside": outside_of(row["depends"]),
            "prs": sorted(number_range(row["raw"] + built, "#")),
            "path": path or (ROADMAP if row["epic"] == "08" else ""),
            "outcome": plain(outcome[1]) if outcome else "",
            "accept": bullets(text, "Acceptance criteria"),
            "decisions": [
                {key: decisions[d][key] for key in ("id", "title", "date", "path")} for d in sorted(mine) if d in decisions
            ],
            "artifacts": artifacts_of(code, path, text, row["raw"] + built, texts, names, answers),
        }
    return out


def bullets(text, title):
    part = re.search(rf"^(?:## |\*\*){title}.*?$(.+?)(?=^## |^\*\*|^---|\Z)", text, re.S | re.M)
    return [plain(line) for line in re.findall(r"^(?:- (?:\[.\] )?|\d+\. )(.+)$", part[1] if part else "", re.M)][:12]


def artifacts_of(code, path, text, raw, texts, names, answers):
    out = []
    if path:
        out.append(["spec", heading(text, path), path])
    for link in re.findall(r"\*\*Capabilit(?:y|ies):\*\*.*?\]\(([^)#]+\.md)", text):
        target = resolve(path, link)
        if target in texts:
            out.append(["design", heading(texts[target], target), target])
            for name in dict.fromkeys(re.findall(r"diagrams/([\w-]+)\.(?:png|puml)", texts[target] + text)):
                picture = f"docs/architecture/diagrams/{name}.png"
                if picture in names:
                    out.append(["diagram", name.replace("-", " ").capitalize(), picture])
    records = {n for n in re.findall(r"Response (\d{4})", raw) if n in answers}
    records |= {n for n, file in answers.items() if f"FEATURE-{code}" in texts[file][:900]}
    for number in sorted(records, reverse=True)[:6]:
        out.append(["record", heading(texts[answers[number]], number), answers[number]])
    return [item for n, item in enumerate(out) if item[2] not in [other[2] for other in out[:n]]]


def resolve(path, link):
    parts = path.split("/")[:-1]
    for step in link.split("/"):
        if step == "..":
            parts = parts[:-1]
        elif step not in (".", ""):
            parts.append(step)
    return "/".join(parts)


PROTOTYPES = {
    "05": [["Dashboard prototype v1.2", "idea-boards/dashboard-revamped-v1.2/index.html"]],
    "07": [["Web prototype v1.2", "idea-boards/web-v1.2/index.html"]],
    "08": [
        ["iOS prototype", "idea-boards/ios-v1/index.html"],
        ["Android prototype", "idea-boards/android-v1/index.html"],
        ["Android module docs", "idea-boards/android-v1/docs.html"],
    ],
}


def read_epics(texts, status, names):
    rows = {plain(row["ID"])[-2:]: row for row in table_rows(status, "Epics Directory") if "ID" in row}
    out = {}
    for path, text in texts.items():
        found = re.match(r"docs/plans/epics/(\d\d)-([^/]+)/epic\.md$", path)
        if not found:
            continue
        code, slug = found[1], found[2]
        folder = path.rsplit("/", 1)[0]
        about = re.search(r"^## \d*\.? ?(?:Summary|Goal|Overview|Objective|Mission).*?\n+(.+?)\n\n", text, re.S | re.M)
        full = re.sub(r"^Epic \d+ — |^EPIC-\d+[ :·—-]*", "", heading(text, slug))
        plans = sorted(p for p in texts if p.rsplit("/", 1)[0] == folder and p != path)
        out[code] = {
            "name": slug.replace("-", " ").capitalize().replace("cms", "CMS"),
            "full": full,
            "summary": plain(about[1])[:360] if about else "",
            "needs": re.findall(r"EPIC-(\d\d)", rows.get(code, {}).get("Depends on", "")),
            "artifacts": [["plan", heading(text, path), path]]
            + [["plan", heading(texts[p], p), p] for p in plans]
            + [["prototype", *item] for item in PROTOTYPES.get(code, []) if item[1] in names],
        }
    return dict(sorted(out.items()))


def read_waiting(status):
    """Open rows of 'Waiting on the User'. They become checks and decisions without an issue."""
    out = []
    for row in table_rows(status, "Waiting on the User"):
        text, about = plain(row.get("Decision", "")), " ".join(row.values())
        if plain(row.get("Status", "")).startswith("Closed") or not text:
            continue
        out.append(
            {
                "title": question_title(row["Decision"]),
                "text": text,
                "advice": plain(row.get("Recommendation", "")),
                "decision": bool(re.match(r"(?:Should|Which|Approve|Decide|Pick)\b", text)),
                "features": features_in(row.get("Blocks", "")) or features_in(row["Decision"]),
                "numbers": [int(n) for n in re.findall(r"#(\d+)", plain(about))],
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
