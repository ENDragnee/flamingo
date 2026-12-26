"""What happens on GitHub after a click. Nothing else in the board writes.

Every action first reads the issues again and works out the plan itself. When the plan is not the
one the person saw, it writes nothing and hands back the new one. A second try after a failure
skips what is already done.
"""

import threading

import github


class Refused(Exception):
    """Nothing was written. `plan_changed` tells the page to show the item again first."""

    def __init__(self, text, plan_changed=False):
        super().__init__(text)
        self.plan_changed = plan_changed


class Stopped(github.GitHubError):
    """GitHub failed halfway. `id` lets the page ask to go on from there."""

    def __init__(self, text, kind, id):
        super().__init__(kind, text)
        self.id = id


class Writer:
    def __init__(self, board):
        self.board = board
        self.lock = threading.Lock()
        self.last = {"id": 0, "closed": [], "left": []}

    def run(self, action, request, tell):
        """Run one action. `tell(progress)` is called after each step on GitHub."""
        if not self.lock.acquire(blocking=False):
            raise Refused("Another change is still being written. Wait for it to finish.")
        try:
            steps = {"record": self.record, "close": self.close, "retry": self.retry, "undo": self.undo}
            return steps[action](request, tell)
        finally:
            self.lock.release()

    def item(self, number):
        if type(number) is not int:
            raise Refused("That is not an issue number.")
        data = self.board.reread_issues()
        for item in data["items"].values():
            if item["issue"] == number:
                if item["closed"]:
                    who = github.closed_by(number)
                    raise Refused(f"#{number} is already closed{f' by {who}' if who else ''}.", plan_changed=True)
                return item, data
        raise Refused(f"#{number} is not on the board.", plan_changed=True)

    # ------------------------------------------------------------ actions

    def record(self, request, tell):
        """The result of a check, or the answer to a decision."""
        note = str(request.get("note") or "").strip()
        works = request.get("result") == "ok"
        item, data = self.item(request.get("issue"))
        if item["kind"] not in ("check", "decision"):
            raise Refused("Only checks and decisions take a result.")
        if item["unmet"]:
            raise Refused(f"{item['title']} still waits for something else.", plan_changed=True)
        if not note and (not works or item["kind"] == "decision"):
            raise Refused("Write a note first.")
        if not works:
            if item["kind"] == "decision":
                raise Refused("A decision takes an answer, not a failure.")
            return self.report_bug(item, note, tell)
        features = [data["items"][key] for key in item["finishes"]]
        self.same_plan(request, [item["issue"], *[feature["issue"] for feature in features]])
        first = note or "Checked. It works."
        rest = [(feature["issue"], self.evidence(feature, data, item)) for feature in features]
        return self.close_all([(item["issue"], first), *rest], tell)

    def close(self, request, tell):
        """Close an item whose work is done but whose issue stayed open."""
        item, data = self.item(request.get("issue"))
        if not item["finished"]:
            raise Refused(f"{item['title']} is not finished any more.", plan_changed=True)
        self.same_plan(request, [item["issue"]])
        return self.close_all([(item["issue"], self.evidence(item, data))], tell)

    def retry(self, request, tell):
        """Go on where the last click failed. What is closed by now is skipped."""
        if request.get("id") != self.last["id"] or not self.last["left"]:
            raise Refused("There is nothing left to try again.", plan_changed=True)
        still_open = {item["issue"] for item in self.board.reread_issues()["items"].values() if not item["closed"]}
        self.last["left"] = [step for step in self.last["left"] if step[0] in still_open]
        return self.carry_on(tell)

    def undo(self, request, tell):
        """Reopen everything that the last click closed."""
        if request.get("id") != self.last["id"] or not self.last["closed"]:
            raise Refused("There is nothing left to undo.")
        numbers = list(self.last["closed"])
        for count, number in enumerate(reversed(numbers), 1):
            github.reopen_issue(number, "Reopened from the board.")
            self.last["closed"].remove(number)
            tell({"done": count, "total": len(numbers)})
        self.board.reread_issues()
        return {"reopened": numbers}

    # ------------------------------------------------------------ steps

    def same_plan(self, request, numbers):
        if sorted(request.get("expected") or []) != sorted(numbers):
            raise Refused("Something changed on GitHub since you opened this. Nothing was closed.", plan_changed=True)

    def evidence(self, item, data, check=None):
        prs = [f"#{n}" for n in item["prs"] if data["prs"].get(n, {}).get("onMain")]
        said = f"Closed from the board: {check['title']} (#{check['issue']}) passed, and nothing else is left." if check else (
            "Closed from the board: nothing is left to do."
        )
        return said + (f"\n\nOn main through {', '.join(prs[-12:])}." if prs else "")

    def close_all(self, plan, tell):
        self.last = {"id": self.last["id"] + 1, "closed": [], "left": plan}
        return self.carry_on(tell)

    def carry_on(self, tell):
        closed, left = self.last["closed"], self.last["left"]
        total = len(closed) + len(left)
        while left:
            number, text = left[0]
            try:
                github.comment_once(number, text)
                github.close_issue(number)
            except github.GitHubError as error:
                done = f"Closed {', '.join(f'#{n}' for n in closed)}. " if closed else ""
                raise Stopped(f"{done}Could not close #{number}: {error}", error.kind, self.last["id"]) from None
            closed.append(number)
            left.pop(0)
            tell({"done": len(closed), "total": total})
        self.board.reread_issues()
        return {"id": self.last["id"], "closed": list(closed)}

    def report_bug(self, item, note, tell):
        labels = [label for label in item.get("labels", []) if label.startswith("track:")]
        title = f"Does not work: {item['title']}"
        for other in self.board.data["items"].values():
            if other["kind"] == "bug" and not other["closed"] and other["title"] == title:
                # An earlier try made the bug, and only the link to the check failed.
                github.link_blocking(other["issue"], item["issue"])
                url = other["url"]
                break
        else:
            text = f"{note}\n\nFound while checking #{item['issue']}: {item['title']}."
            url = github.create_bug(title, text, labels, item["issue"])
        tell({"done": 1, "total": 1})
        self.board.reread_issues()
        return {"bug": url}
