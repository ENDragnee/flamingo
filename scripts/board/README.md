# The project board

```bash
pnpm board                # http://localhost:9001
pnpm board --port 9100    # when 9001 is in use
pnpm test:board           # unit tests, none of them reaches GitHub
```

It needs Python 3.9 or later, git, and `gh` 2.107 or later, signed in with `gh auth login`. There is nothing to install and nothing to build. Stop it with Ctrl C.

What it shows, its rules and its code map: [`docs/features/project-board`](../../docs/features/project-board/README.md). How to work with epics, features and decisions: [`docs/working-guide.md`](../../docs/working-guide.md).

Delete `scripts/board/.cache/` to make it read everything again.

To change the page, edit a file in `page/` and reload. To change a rule, edit `rules.py`, add a test in `tests/test_rules.py`, and start the server again.
