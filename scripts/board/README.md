# The project board

```bash
pnpm board                # http://localhost:9001
pnpm board --port 9100    # when 9001 is in use
pnpm test:board           # unit tests, none of them reaches GitHub
```

It needs Python 3.9 or later, Node, git, and `gh` signed in with `gh auth login`. There is nothing to install and nothing to build. Stop it with Ctrl C.

**A new Claude session starts here:** [ARCH-010 §7](../../docs/architecture/ARCH-010-project-board.md#7-for-a-new-session).

What it shows, its rules and its code map: [ARCH-010](../../docs/architecture/ARCH-010-project-board.md). How epics, features, tracks and dependencies are written: [`docs/README.md`](../../docs/README.md), "Tracking features".

Delete `scripts/board/.cache/` to make it read everything again.

To change the page, edit a file in `page/` and reload. To change a rule, edit `rules.py`, add a test in `tests/test_rules.py`, and start the server again. The documents are parsed by `scripts/docs` (`node scripts/docs/cli.mjs json`); change the parser there, not here.
