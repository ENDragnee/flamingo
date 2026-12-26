import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import { buildGraph, renderFeaturesPage } from "./graph.mjs";
import {
  check,
  collect,
  exportDocs,
  find,
  headingAnchor,
  nextId,
  parseFrontmatter,
  renderIndex,
  slugify,
} from "./lib.mjs";

let root;

function write(path, text) {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function decision(id, extra = "") {
  return `---\nid: ${id}\ntitle: Use the thing\nstatus: accepted\ndate: 2026-12-19\ndecided-by: user\n${extra}---\n\n# ${id}\n`;
}

/** A small repository with one epic, one decision and one architecture doc. */
function seed() {
  write("docs/README.md", "# Docs\n");
  write("docs/decisions/DEC-0001-use-the-thing.md", decision("DEC-0001", "epics: [EPIC-01]\n"));
  write(
    "docs/architecture/ARCH-001-overview.md",
    "---\nid: ARCH-001\ntitle: Overview\nstatus: current\nupdated: 2026-12-19\n---\n\nSee [DEC](../decisions/DEC-0001-use-the-thing.md).\n",
  );
  write(
    "openspec/changes/add-thing/README.md",
    "---\nid: EPIC-01\ntitle: The thing\n---\n\n# add-thing\n",
  );
  write(
    "openspec/changes/add-thing/tasks.md",
    "# Tasks\n\n## 1. FEATURE-0101 · Setup\n\n- [x] 1.1 [backend] Do it\n- [ ] 1.2 [backend] Do more\n\n## 2. FEATURE-0102 · Screens\n\n- [ ] 2.1 [frontend] Draw\n\n## Workflow follow-up\n",
  );
  write(
    "openspec/changes/add-thing/design.md",
    "# Design\n\n## Decisions\n\n### D1. Keep it small\n\nText.\n",
  );
  write(
    "STATUS.md",
    "# Status\n\n| ID | Question | Epics |\n| --- | --- | --- |\n| Q-01 | How big? | EPIC-01 |\n",
  );
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "docs-test-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("parseFrontmatter", () => {
  it("reads strings and lists", () => {
    assert.deepEqual(
      parseFrontmatter("---\nid: DEC-0001\nepics: [EPIC-01, EPIC-02]\nsupersedes: []\n---\nbody"),
      {
        id: "DEC-0001",
        epics: ["EPIC-01", "EPIC-02"],
        supersedes: [],
      },
    );
  });

  it("returns null without a block", () => {
    assert.equal(parseFrontmatter("# Title\n"), null);
  });

  it("rejects a line that is not key: value", () => {
    assert.throws(() => parseFrontmatter("---\njust text\n---\n"), /bad frontmatter line/);
  });
});

describe("ids and slugs", () => {
  it("gives the next number after the highest", () => {
    const entries = [
      { kind: "DEC", id: "DEC-0001" },
      { kind: "DEC", id: "DEC-0007" },
      { kind: "ARCH", id: "ARCH-002" },
    ];
    assert.equal(nextId("DEC", entries), "DEC-0008");
    assert.equal(nextId("ARCH", entries), "ARCH-003");
    assert.equal(nextId("ARCH", []), "ARCH-001");
  });

  it("slugifies titles", () => {
    assert.equal(slugify("PostgreSQL with Prisma 7"), "postgresql-with-prisma-7");
    assert.equal(slugify("Writes go through `/api/v1`"), "writes-go-through-api-v1");
  });

  it("builds GitHub heading anchors", () => {
    assert.equal(headingAnchor("1. FEATURE-0101 · Setup"), "1-feature-0101--setup");
    assert.equal(
      headingAnchor('D6. Live updates: a "something changed" signal'),
      "d6-live-updates-a-something-changed-signal",
    );
  });
});

describe("collect", () => {
  it("finds every kind of entry", () => {
    seed();
    const { entries, problems } = collect(root);
    assert.deepEqual(problems, []);
    assert.deepEqual(
      entries.map((entry) => `${entry.kind} ${entry.id} ${entry.status}`),
      [
        "DEC DEC-0001 accepted",
        "ARCH ARCH-001 current",
        "EPIC EPIC-01 active",
        "FEATURE FEATURE-0101 1/2",
        "FEATURE FEATURE-0102 todo",
        "DESIGN EPIC-01/D1 ",
        "Q Q-01 open",
      ],
    );
  });

  it("reports a task group heading without its feature ID, or with the wrong one", () => {
    seed();
    write(
      "openspec/changes/add-thing/tasks.md",
      "## 1. Setup\n\n- [ ] 1.1 [backend] x\n\n## 2. FEATURE-0103 · Screens\n",
    );
    const { problems } = collect(root);
    assert.equal(problems.length, 2);
    assert.match(problems[0], /heading must read "## 1\. FEATURE-0101 · <title>"/);
    assert.match(problems[1], /FEATURE-0103 should be FEATURE-0102/);
  });

  it("reports a decision whose file name and id disagree", () => {
    seed();
    write("docs/decisions/DEC-0002-other.md", decision("DEC-0003"));
    assert.match(collect(root).problems.join("\n"), /id DEC-0003 does not match the file name/);
  });

  it("reports a missing field and a bad status", () => {
    seed();
    write(
      "docs/decisions/DEC-0002-other.md",
      "---\nid: DEC-0002\ntitle: X\nstatus: maybe\ndate: 2026-12-19\n---\n",
    );
    const problems = collect(root).problems.join("\n");
    assert.match(problems, /missing "decided-by"/);
    assert.match(problems, /status "maybe"/);
  });

  it("requires every change to name its epic", () => {
    seed();
    write("openspec/changes/add-other/README.md", "# add-other\n");
    assert.match(
      collect(root).problems.join("\n"),
      /add-other\/README\.md: frontmatter needs "id: EPIC-NN"/,
    );
  });
});

describe("check", () => {
  it("passes a consistent repository", () => {
    seed();
    const { entries } = collect(root);
    const features = renderFeaturesPage(buildGraph(entries));
    write("docs/INDEX.md", renderIndex(entries));
    write("docs/FEATURES.md", features);
    assert.deepEqual(check(root, { index: renderIndex(entries), features }).problems, []);
  });

  it("reports unknown IDs and broken links, but not inside code", () => {
    seed();
    write(
      "docs/notes.md",
      "See DEC-0009 and [gone](missing.md).\n\n`DEC-0010` and\n\n```\nDEC-0011\n```\n",
    );
    const problems = check(root).problems;
    assert.deepEqual(problems, [
      "docs/notes.md:1: unknown DEC-0009",
      "docs/notes.md:1: broken link missing.md",
    ]);
  });

  it("does not check references inside frontmatter, such as the question a decision answers", () => {
    seed();
    write("docs/decisions/DEC-0002-answer.md", decision("DEC-0002", "answers: Q-09\n"));
    assert.deepEqual(check(root).problems, []);
  });

  it("reports an ID used twice", () => {
    seed();
    write("docs/decisions/DEC-0001-again.md", decision("DEC-0001"));
    assert.match(check(root).problems.join("\n"), /DEC-0001 is used twice/);
  });

  it("requires a superseded decision to name its successor", () => {
    seed();
    write("docs/decisions/DEC-0002-newer.md", decision("DEC-0002", "supersedes: [DEC-0001]\n"));
    assert.match(
      check(root).problems.join("\n"),
      /superseded by DEC-0002, but its "superseded-by" does not say so/,
    );
  });

  it("requires every workspace package in the package map", () => {
    seed();
    write("packages/thing/package.json", JSON.stringify({ name: "@waldo/thing" }));
    write("docs/mappings/packages.md", "# Packages\n");
    assert.match(check(root).problems.join("\n"), /@waldo\/thing is not listed/);
  });

  it("reports a stale index and a stale feature page", () => {
    seed();
    write("docs/INDEX.md", "old");
    write("docs/FEATURES.md", "old");
    const { entries } = collect(root);
    const problems = check(root, {
      index: renderIndex(entries),
      features: renderFeaturesPage(buildGraph(entries)),
    }).problems.join("\n");
    assert.match(problems, /INDEX\.md is out of date/);
    assert.match(problems, /FEATURES\.md is out of date/);
  });
});

describe("exportDocs", () => {
  it("gives entries with anchors, the graph with states and tracks, and the problems", () => {
    seed();
    const { entries, graph, problems } = exportDocs(root);
    const feature = entries.find((entry) => entry.id === "FEATURE-0101");
    assert.equal(feature.anchor, headingAnchor(feature.heading));
    const nodes = Object.fromEntries(graph.map((node) => [node.id, node]));
    assert.equal(nodes["FEATURE-0101"].state, "active");
    assert.equal(nodes["FEATURE-0102"].state, "ready");
    assert.deepEqual(
      nodes["FEATURE-0101"].tasks.map(({ number, done, track }) => [number, done, track]),
      [
        ["1.1", true, "backend"],
        ["1.2", false, "backend"],
      ],
    );
    assert.deepEqual(problems, []);
    assert.doesNotThrow(() => JSON.stringify({ entries, graph, problems }));
  });
});

describe("find", () => {
  it("matches an ID exactly, in any case", () => {
    seed();
    const { entries } = collect(root);
    assert.deepEqual(
      find(entries, "feature-0102").map((entry) => entry.id),
      ["FEATURE-0102"],
    );
    assert.deepEqual(
      find(entries, "EPIC-01/D1").map((entry) => entry.id),
      ["EPIC-01/D1"],
    );
  });

  it("falls back to words in the title", () => {
    seed();
    const { entries } = collect(root);
    assert.deepEqual(
      find(entries, "keep small").map((entry) => entry.id),
      ["EPIC-01/D1"],
    );
    assert.deepEqual(find(entries, "nothing like this"), []);
  });
});

describe("renderIndex", () => {
  it("sorts each section by ID, numbers numerically", () => {
    seed();
    write("openspec/changes/add-thing/design.md", "### D10. Ten\n\n### D2. Two\n");
    write("openspec/changes/add-aaa/README.md", "---\nid: EPIC-02\ntitle: Second\n---\n");
    const index = renderIndex(collect(root).entries);
    assert.ok(index.indexOf("[EPIC-01]") < index.indexOf("[EPIC-02]"));
    assert.ok(index.indexOf("[EPIC-01/D2]") < index.indexOf("[EPIC-01/D10]"));
  });

  it("links each entry to its file and heading", () => {
    seed();
    const index = renderIndex(collect(root).entries);
    assert.match(
      index,
      /\| \[DEC-0001\]\(decisions\/DEC-0001-use-the-thing\.md\) \| Use the thing \| accepted \| 2026-12-19 \| EPIC-01 \|/,
    );
    assert.match(
      index,
      /\[FEATURE-0101\]\(\.\.\/openspec\/changes\/add-thing\/tasks\.md#1-feature-0101--setup\)/,
    );
    assert.match(
      index,
      /\[EPIC-01\/D1\]\(\.\.\/openspec\/changes\/add-thing\/design\.md#d1-keep-it-small\)/,
    );
  });
});
