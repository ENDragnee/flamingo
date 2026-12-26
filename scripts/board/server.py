#!/usr/bin/env python3
"""The Flamingo board: one page that shows the project, and closes GitHub issues from it when there are any.

    pnpm board            # http://localhost:9001
    pnpm board --port 9100

Python standard library only. docs/architecture/ARCH-010-project-board.md explains the files and the rules.
"""

import argparse
import json
import mimetypes
import secrets
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import github
import repo
from board import Board
from writer import Refused, Writer

PAGE = Path(__file__).resolve().parent / "page"
GUIDE = PAGE.parents[2] / "docs" / "README.md"
MAX_BODY = 64 * 1024


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port, board):
        super().__init__(("127.0.0.1", port), Handler)
        port = self.server_port
        self.board, self.writer = board, Writer(board)
        # The board and the prototypes from the repository get different origins on purpose:
        # script inside a prototype cannot read the token or post to the board.
        self.board_host, self.files_host = f"localhost:{port}", f"127.0.0.1:{port}"
        self.token = secrets.token_urlsafe(32)
        self.policy = (
            "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; "
            f"connect-src 'self'; frame-src http://{self.files_host}; base-uri 'none'; form-action 'none'; "
            "frame-ancestors 'none'"
        )


class Handler(BaseHTTPRequestHandler):
    server_version = "board"

    def log_message(self, *args):
        pass

    # ------------------------------------------------------------ reading

    def do_GET(self):
        address = urlsplit(self.path)
        path = unquote(address.path)
        host = self.headers.get("Host", "")
        if host == self.server.files_host:
            if repo.PROTOTYPE_DIRS and path.startswith(tuple(f"/{folder}/" for folder in repo.PROTOTYPE_DIRS)):
                return self.send_file(repo.read_file(path[1:], repo.PROTOTYPE_DIRS), path)
            return self.redirect(f"http://{self.server.board_host}/")
        if host != self.server.board_host:
            return self.send(403, b"This page is only for this computer.")
        if path == "/":
            page = (PAGE / "index.html").read_text().replace("{{token}}", self.server.token)
            return self.send(200, page.encode(), "text/html; charset=utf-8")
        if path == "/guide.md":  # From this checkout: it describes the board that is running.
            return self.send_file(GUIDE.read_bytes(), path)
        if path == "/api/board":
            have = parse_qs(address.query).get("have", [None])[0]
            return self.send_json(200, {**self.server.board.view(have), "files": f"http://{self.server.files_host}/"})
        if path.startswith(("/docs/", "/openspec/")) and path.endswith((".md", ".png", ".jpg", ".svg", ".webp")):
            return self.send_file(repo.read_file(path[1:]), path)
        asset = PAGE / path[1:]
        if asset.parent == PAGE and asset.is_file():
            return self.send_file(asset.read_bytes(), path)
        return self.send(404, b"Not found")

    # ------------------------------------------------------------ writing

    def do_POST(self):
        """Refuse everything that does not come from the board's own page in this browser."""
        action = self.path.removeprefix("/api/")
        sent = self.headers.get("X-Board-Token", "")
        if (
            self.headers.get("Host") != self.server.board_host
            or self.headers.get("Origin") != f"http://{self.server.board_host}"
            or not secrets.compare_digest(sent.encode(), self.server.token.encode())
        ):
            return self.send_json(403, {"error": "Reload the page and try again."})
        try:
            size = int(self.headers.get("Content-Length", 0))
            request = json.loads(self.rfile.read(size)) if 0 < size <= MAX_BODY else None
        except ValueError:
            request = None
        if not isinstance(request, dict):
            return self.send_json(400, {"error": "The request could not be read."})
        if action == "refresh":
            self.server.board.start_refresh()
            return self.send_json(200, {})
        if action not in ("record", "close", "retry", "undo"):
            return self.send_json(404, {"error": "Not found"})
        self.stream(action, request)

    def stream(self, action, request):
        """One JSON line per step, so the page can say 'Closing 3 of 7'.

        A page that goes away does not stop the work: what the person confirmed still happens.
        """
        self.send_response(200)
        self.common_headers("application/x-ndjson")
        self.end_headers()

        def tell(message):
            try:
                self.wfile.write(json.dumps(message).encode() + b"\n")
                self.wfile.flush()
            except OSError:
                pass

        try:
            result = {"result": self.server.writer.run(action, request, tell)}
        except Refused as error:
            result = {"error": str(error), "changed": error.plan_changed}
        except github.GitHubError as error:
            result = {"error": str(error), "kind": error.kind, "retry": getattr(error, "id", None)}
        tell(result)

    # ------------------------------------------------------------ answers

    def common_headers(self, kind):
        self.send_header("Content-Type", kind)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        if self.headers.get("Host") == self.server.board_host:
            self.send_header("Content-Security-Policy", self.server.policy)

    def send(self, status, body, kind="text/plain; charset=utf-8"):
        self.send_response(status)
        self.common_headers(kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, status, value):
        self.send(status, json.dumps(value, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def send_file(self, body, path):
        if body is None:
            return self.send(404, b"Not found")
        kind = mimetypes.guess_type(path)[0] or "text/plain"
        self.send(200, body, f"{kind}; charset=utf-8" if kind.startswith("text/") else kind)

    def redirect(self, url):
        self.send_response(302)
        self.send_header("Location", url)
        self.send_header("Content-Length", "0")
        self.end_headers()


def main():
    parser = argparse.ArgumentParser(description="Run the Flamingo board on this computer.")
    parser.add_argument("--port", type=int, default=9001)
    port = parser.parse_args().port
    try:
        server = Server(port, Board())
    except OSError:
        raise SystemExit(f"Port {port} is in use. Try: pnpm board --port {port + 1}") from None
    server.board.start_refresh()
    print(f"The board is at http://{server.board_host}. Press Ctrl C to stop it.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
