#!/usr/bin/env python3
"""Stands in for `gh` in the tests (BOARD_GH). It keeps the issues in one JSON file.

The file: {"issues": [...], "comments": {"7": [...]}, "calls": [[...]], "fail": {"close 9": "message"}}
"""

import json
import os
import sys
from pathlib import Path


def main(args):
    file = Path(os.environ["FAKE_GH_STATE"])
    state = json.loads(file.read_text())
    issues = {issue["number"]: issue for issue in state["issues"]}
    option = lambda name: args[args.index(name) + 1]
    try:
        if args[:2] == ["api", "graphql"]:
            nodes = [
                {
                    **issue,
                    "labels": {"nodes": [{"name": name} for name in issue["labels"]]},
                    "parent": {"number": issue["parent"]} if issue["parent"] else None,
                    "blockedBy": {"nodes": [{"number": number} for number in issue["blockedBy"]]},
                }
                for issue in state["issues"]
            ]
            page = {"pageInfo": {"hasNextPage": False, "endCursor": None}, "nodes": nodes}
            return print(json.dumps({"data": {"repository": {"issues": page}}}))
        if args[0] == "api" and "/comments" in args[1]:
            return print(json.dumps(state["comments"].get(args[1].split("/")[4], [])))
        if args[0] == "api":
            return print(json.dumps({"who": "someone"}))
        state["calls"].append(args)
        verb = args[1]
        number = int(args[2]) if args[2].isdigit() else None
        problem = state["fail"].get(f"{verb} {number}")
        if problem:
            sys.exit(problem)
        if verb == "comment":
            state["comments"].setdefault(str(number), []).append(sys.stdin.read())
        elif verb == "close":
            issues[number].update(state="CLOSED", stateReason="COMPLETED")
        elif verb == "reopen":
            issues[number].update(state="OPEN", stateReason="REOPENED")
        elif verb == "edit":
            issues[int(option("--add-blocking"))]["blockedBy"].append(number)
        elif verb == "create":
            new = max(issues) + 1
            labels = [args[n + 1] for n, word in enumerate(args) if word == "--label"]
            state["issues"].append(issue_of(new, option("--title"), labels, body=sys.stdin.read()))
            issues[int(option("--blocking"))]["blockedBy"].append(new)
            print(f"https://github.com/test/issues/{new}")
    finally:
        file.write_text(json.dumps(state))


def issue_of(number, title, labels=(), parent=None, blocked_by=(), state="OPEN", body="", reason=None):
    return {
        "number": number,
        "title": title,
        "body": body,
        "state": state,
        "stateReason": reason,
        "url": f"https://github.com/test/issues/{number}",
        "updatedAt": "2026-12-20T10:00:00Z",
        "labels": list(labels),
        "parent": parent,
        "blockedBy": list(blocked_by),
    }


if __name__ == "__main__":
    main(sys.argv[1:])
