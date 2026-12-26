"""The only file that runs `gh`. It uses the login that is already on this machine.

Reading is free to happen at any time. The functions under "Writing" change GitHub, and only
writer.py calls them, after a click.
"""

import json
import os
import re
import shutil
import subprocess
import time

REPO = "etmsoftware/maya-flix"
URL = f"https://github.com/{REPO}/"
OWNER, NAME = REPO.split("/")
PAGE = 100


class GitHubError(Exception):
    """`kind` is signed-out, unreachable or refused. The text is what `gh` said."""

    def __init__(self, kind, text):
        super().__init__(text)
        self.kind = kind


def program():
    """BOARD_GH points the tests at a stand-in, so they never touch GitHub."""
    found = os.environ.get("BOARD_GH") or shutil.which("gh")
    if not found:
        raise GitHubError("signed-out", "The gh command line tool is not installed.")
    return found


def gh(*args, text_in=None, timeout=60):
    try:
        done = subprocess.run(
            [program(), *args],
            input=text_in,
            capture_output=True,
            text=True,
            timeout=timeout,
            env={**os.environ, "GH_PROMPT_DISABLED": "1", "NO_COLOR": "1"},
        )
    except subprocess.TimeoutExpired:
        raise GitHubError("unreachable", f"GitHub did not answer within {timeout} seconds.") from None
    if done.returncode == 0:
        return done.stdout
    said = (done.stderr or done.stdout).strip()[:400] or "gh failed without a message."
    if re.search(r"gh auth login|HTTP 401|Bad credentials", said):
        raise GitHubError("signed-out", said)
    if re.search(r"error connecting|dial tcp|timeout|no such host|HTTP 5\d\d|TLS|network", said, re.I):
        raise GitHubError("unreachable", said)
    raise GitHubError("refused", said)


def graphql(query, **variables):
    args = ["api", "graphql", "-f", f"query={query}", "-f", f"owner={OWNER}", "-f", f"name={NAME}"]
    for key, value in variables.items():
        if value is not None:
            args += ["-F" if isinstance(value, int) else "-f", f"{key}={value}"]
    return json.loads(gh(*args))["data"]


# ---------------------------------------------------------------- reading

ISSUES = """query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    issues(first: 100, after: $after, orderBy: {field: CREATED_AT, direction: ASC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number title body state stateReason url updatedAt
        labels(first: 20) { nodes { name } }
        parent { number }
        blockedBy(first: 50) { nodes { number } }
      } } } }"""

OPEN_PRS = """query($owner: String!, $name: String!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: 50) {
      nodes {
        number mergeable reviewDecision changedFiles
        author { login }
        closingIssuesReferences(first: 10) { nodes { number } }
        latestReviews(first: 10) { nodes { author { login } } }
        commits(last: 1) { totalCount nodes { commit { statusCheckRollup { contexts(first: 60) { nodes {
          __typename
          ... on CheckRun { name status conclusion }
          ... on StatusContext { context state }
        } } } } } }
      } }
    refs(refPrefix: "refs/heads/", first: 100, orderBy: {field: TAG_COMMIT_DATE, direction: DESC}) {
      nodes {
        name
        target { oid ... on Commit { committedDate } }
        associatedPullRequests(first: 1) { totalCount }
      } } } }"""


def read_issues():
    issues, after = [], None
    while True:
        page = graphql(ISSUES, after=after)["repository"]["issues"]
        for node in page["nodes"]:
            node["labels"] = [label["name"] for label in node["labels"]["nodes"]]
            node["parent"] = node["parent"]["number"] if node["parent"] else None
            node["blockedBy"] = [need["number"] for need in node["blockedBy"]["nodes"]]
            issues.append(node)
        if not page["pageInfo"]["hasNextPage"]:
            return issues
        after = page["pageInfo"]["endCursor"]


def check_of(node):
    if node["__typename"] == "StatusContext":
        return {"name": node["context"], "result": node["state"].replace("EXPECTED", "PENDING")}
    done = node["status"] == "COMPLETED"
    return {"name": node["name"].replace("pre-build / ", ""), "result": node["conclusion"] if done else "PENDING"}


def read_open(tries=3):
    """Checks, reviews and conflicts of the open pull requests, and branches that have none.

    GitHub works out a conflict only after someone asks, so a first answer can be UNKNOWN.
    """
    data = graphql(OPEN_PRS)
    nodes = data["repository"]["pullRequests"]["nodes"]
    if tries > 1 and any(node["mergeable"] == "UNKNOWN" for node in nodes):
        time.sleep(2)
        return read_open(tries - 1)
    details = {}
    for node in nodes:
        author = (node["author"] or {}).get("login")
        last = node["commits"]["nodes"]
        rollup = last[0]["commit"]["statusCheckRollup"] if last else None
        details[node["number"]] = {
            "checks": [check_of(check) for check in rollup["contexts"]["nodes"]] if rollup else [],
            "conflict": {"CONFLICTING": True, "MERGEABLE": False}.get(node["mergeable"]),  # None: not known yet
            "reviewed": any((review["author"] or {}).get("login") != author for review in node["latestReviews"]["nodes"]),
            "review": node["reviewDecision"],
            "commits": node["commits"]["totalCount"],
            "files": node["changedFiles"],
            "closes": [issue["number"] for issue in node["closingIssuesReferences"]["nodes"]],
        }
    branches = [
        {"name": ref["name"], "oid": ref["target"]["oid"], "updated": ref["target"]["committedDate"]}
        for ref in data["repository"]["refs"]["nodes"]
        if ref["name"] != "main" and not ref["associatedPullRequests"]["totalCount"]
    ]
    return details, branches, data["viewer"]["login"]


KEEP_PR = (
    "[.[] | {n: .number, title, author: .user.login, state, draft, created: .created_at, merged: .merged_at, "
    "updated: .updated_at, base: .base.ref, head: .head.ref, oid: .merge_commit_sha, body, url: .html_url, "
    "labels: [.labels[].name]}]"
)
CLOSES = re.compile(r"\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)", re.I)
MENTIONS = re.compile(r"\b(?:part of|refs?|for|towards|tracked in|tracker)\s*:?\s+#(\d+)", re.I)


def read_prs(known):
    """Every pull request, reading only the pages that changed since the last time.

    The list comes newest change first, 100 at a time. Longer pages failed with HTTP 502.
    """
    newest = max((pr["updated"] for pr in known.values()), default="")
    prs, page = dict(known), 1
    while True:
        query = f"repos/{REPO}/pulls?state=all&sort=updated&direction=desc&per_page={PAGE}&page={page}"
        batch = json.loads(gh("api", query, "--jq", KEEP_PR))
        for pr in batch:
            prs[pr["n"]] = tidy_pr(pr)
        if len(batch) < PAGE or batch[-1]["updated"] < newest:
            return prs
        page += 1


def tidy_pr(pr):
    body, title = pr.pop("body") or "", pr["title"]
    numbers = lambda pattern: sorted({int(n) for n in pattern.findall(body)})
    in_title, in_body = set(re.findall(r"FEATURE-(\d{4})", title)), set(re.findall(r"FEATURE-(\d{4})", body))
    in_head = set(re.findall(r"/(\d{4})-", pr["head"]))
    epics = set(re.findall(r"EPIC-(\d{2})", title)) or set(re.findall(r"EPIC-(\d{2})", body))
    pr["state"] = "merged" if pr["merged"] else pr["state"]
    pr["title"] = re.sub(r"\s*\[Response \d+\]|\s*\((?:FEATURE|EPIC)-[^)]*\)", "", title)
    pr["closes"] = numbers(CLOSES)
    pr["mentions"] = [n for n in numbers(MENTIONS) if n not in pr["closes"]]
    # A body often names other features as background. It counts only when it names a single one.
    pr["features"] = sorted(in_title | in_head | (in_body if len(in_body) == 1 and not in_title else set()))
    pr["epics"] = sorted(epics) if len(epics) == 1 else []
    return pr


def closed_by(number):
    """Who closed an issue last, for the message when someone else was faster."""
    query = f"repos/{REPO}/issues/{int(number)}"
    return json.loads(gh("api", query, "--jq", "{who: .closed_by.login}"))["who"]


# ---------------------------------------------------------------- writing


def comment_once(number, text):
    """Comment, unless the same text is already there from an earlier try that failed later on."""
    query = f"repos/{REPO}/issues/{int(number)}/comments?per_page=100"
    said = json.loads(gh("api", query, "--paginate", "--jq", "[.[].body]").replace("][", ",") or "[]")
    if text.strip() not in (body.strip() for body in said):
        gh("issue", "comment", str(int(number)), "-R", REPO, "--body-file", "-", text_in=text)


def close_issue(number):
    gh("issue", "close", str(int(number)), "-R", REPO, "--reason", "completed")


def reopen_issue(number, text):
    gh("issue", "reopen", str(int(number)), "-R", REPO, "--comment", text)


def link_blocking(number, blocks):
    gh("issue", "edit", str(int(number)), "-R", REPO, "--add-blocking", str(int(blocks)))


def create_bug(title, text, labels, blocking):
    args = ["issue", "create", "-R", REPO, "--title", title, "--body-file", "-", "--blocking", str(int(blocking))]
    for label in ["bug", *labels]:
        args += ["--label", label]
    return gh(*args, text_in=text).strip()
