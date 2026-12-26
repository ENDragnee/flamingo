import http.client
import json
import threading
import unittest
from unittest import mock

import samples  # noqa: F401  (puts the board on the path)

import repo
import server
from writer import Refused


class FakeBoard:
    refreshed = 0

    def view(self, have=None):
        return {"board": None if have == "v1" else {"items": {}}, "version": "v1", "error": None, "refreshing": False}

    def start_refresh(self):
        self.refreshed += 1


class Serving(unittest.TestCase):
    def setUp(self):
        self.server = server.Server(0, FakeBoard())
        self.port = self.server.server_port
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.host = f"localhost:{self.port}"

    def ask(self, method, path, body=None, **headers):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        self.addCleanup(connection.close)
        connection.request(method, path, body, {"Host": self.host, **{k.replace("_", "-"): v for k, v in headers.items()}})
        answer = connection.getresponse()
        return answer, answer.read()

    def post(self, action, body, **headers):
        own = {"Origin": f"http://{self.host}", "X_Board_Token": self.server.token}
        return self.ask("POST", f"/api/{action}", json.dumps(body), **{**own, **headers})

    def test_the_page_carries_the_token_and_a_strict_policy(self):
        answer, body = self.ask("GET", "/")
        self.assertEqual(answer.status, 200)
        self.assertIn(self.server.token.encode(), body)
        self.assertIn("script-src 'self'", answer.headers["Content-Security-Policy"])
        self.assertIn("frame-ancestors 'none'", answer.headers["Content-Security-Policy"])

    def test_every_part_of_the_page_is_served(self):
        for path in ("/main.js", "/board.css", "/guide.md", "/logo.svg"):
            self.assertEqual(self.ask("GET", path)[0].status, 200, path)

    def test_a_page_that_is_up_to_date_gets_no_board_again(self):
        self.assertEqual(json.loads(self.ask("GET", "/api/board")[1])["board"], {"items": {}})
        self.assertEqual(json.loads(self.ask("GET", "/api/board?have=old")[1])["board"], {"items": {}})
        self.assertIsNone(json.loads(self.ask("GET", "/api/board?have=v1")[1])["board"])

    def test_a_foreign_host_name_gets_nothing(self):
        for host in ("evil.example", f"evil.example:{self.port}", "localhost"):
            answer, body = self.ask("GET", "/", Host=host)
            self.assertEqual(answer.status, 403)
            self.assertNotIn(self.server.token.encode(), body)

    def test_files_outside_the_page_and_the_documents_stay_private(self):
        for path in (
            "/../server.py",
            "/%2e%2e/server.py",
            "/docs/../AGENTS.md",
            "/docs/%2e%2e/.env",
            "/openspec/../.env",
            "/apps/web/package.json",
            "/idea-board/v4/Inn-bar-restuarant.html",
            "/STATUS.md",
        ):
            self.assertEqual(self.ask("GET", path)[0].status, 404, path)
        self.assertIsNone(repo.read_file("docs/../AGENTS.md"))
        self.assertIsNone(repo.read_file("openspec/../AGENTS.md"))
        self.assertIsNone(repo.read_file("package.json"))
        self.assertIsNone(repo.read_file("idea-board/v4/index.html"))

    def test_the_documents_are_served_from_docs_and_openspec(self):
        with mock.patch.object(repo, "read_file", return_value=b"# Tasks") as read:
            for path in ("/docs/decisions/DEC-0001-x.md", "/openspec/changes/add-menu/tasks.md"):
                self.assertEqual(self.ask("GET", path)[0].status, 200, path)
        self.assertEqual([call.args[0] for call in read.call_args_list], [
            "docs/decisions/DEC-0001-x.md",
            "openspec/changes/add-menu/tasks.md",
        ])

    def test_prototypes_live_on_an_origin_that_never_sees_the_token(self):
        files = f"127.0.0.1:{self.port}"
        self.assertEqual(self.ask("GET", "/idea-board/v4/x.html", Host=files)[0].status, 302)  # None are served yet.
        with (
            mock.patch.object(repo, "PROTOTYPE_DIRS", ("idea-board",)),
            mock.patch.object(repo, "read_file", return_value=b"<p>hi</p>") as read,
        ):
            self.assertEqual(self.ask("GET", "/idea-board/v4/x.html", Host=files)[0].status, 200)
            self.assertEqual(read.call_args.args, ("idea-board/v4/x.html", ("idea-board",)))
            self.assertEqual(self.ask("GET", "/idea-board/v4/x.html")[0].status, 404)
        for path in ("/", "/api/board"):
            answer, body = self.ask("GET", path, Host=files)
            self.assertEqual((answer.status, answer.headers["Location"]), (302, f"http://{self.host}/"))
            self.assertEqual(body, b"")

    def test_only_the_page_itself_can_write(self):
        with mock.patch.object(self.server.writer, "run") as run:
            for headers in (
                {"Origin": "http://evil.example"},
                {"Origin": f"http://127.0.0.1:{self.port}"},
                {"Origin": "null"},
                {"X_Board_Token": "guess"},
                {"X_Board_Token": ""},
                {"Host": f"127.0.0.1:{self.port}"},
            ):
                self.assertEqual(self.post("close", {"issue": 1}, **headers)[0].status, 403, headers)
            answer, _ = self.ask("POST", "/api/close", "{}")
            self.assertEqual(answer.status, 403)
            self.assertEqual(self.post("delete", {})[0].status, 404)
            self.assertEqual(self.post("close", [1])[0].status, 400)
            run.assert_not_called()

    def test_progress_and_result_come_line_by_line(self):
        def run(action, request, tell):
            tell({"done": 1, "total": 1})
            return {"id": 1, "closed": [request["issue"]]}

        with mock.patch.object(self.server.writer, "run", run):
            lines = [json.loads(line) for line in self.post("close", {"issue": 7})[1].splitlines()]
        self.assertEqual(lines, [{"done": 1, "total": 1}, {"result": {"id": 1, "closed": [7]}}])

    def test_a_refusal_says_why(self):
        with mock.patch.object(self.server.writer, "run", side_effect=Refused("Too late.", plan_changed=True)):
            self.assertEqual(json.loads(self.post("close", {"issue": 7})[1]), {"error": "Too late.", "changed": True})

    def test_refresh(self):
        self.assertEqual(self.post("refresh", {})[0].status, 200)
        self.assertEqual(self.server.board.refreshed, 1)


if __name__ == "__main__":
    unittest.main()
