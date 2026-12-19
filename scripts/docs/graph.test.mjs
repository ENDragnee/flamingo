import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import { layout, renderBoard } from "./board.mjs";
import {
  buildGraph,
  checkGraph,
  graphData,
  renderBrief,
  renderFeaturesPage,
  renderGraph,
  renderNext,
} from "./graph.mjs";
import { check, collect, parseDepends, renderIndex } from "./lib.mjs";

let root;

function write(path, text) {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function epic(change, id, depends = "") {
  write(
    `openspec/changes/${change}/README.md`,
    `---\nid: ${id}\ntitle: ${change}\n${depends ? `depends: [${depends}]\n` : ""}---\n\n# ${change}\n`,
  );
}

/**
 * EPIC-01: 0101 done, 0102 active, 0103 needs 0102's first task (done) and is
 * ready, 0104 needs all of 0102 and is blocked. EPIC-02 depends on EPIC-01.
 */
function seed() {
  epic("add-one", "EPIC-01");
  write(
    "openspec/changes/add-one/tasks.md",
    [
      "# Tasks",
      "",
      "## 1. FEATURE-0101 · Base",
      "",
      "- [x] 1.1 Lay it",
      "",
      "## 2. FEATURE-0102 · Walls",
      "",
      "Depends on: FEATURE-0101.",
      "",
      "- [x] 2.1 North wall",
      "- [ ] 2.2 South wall as in design.md D1 and DEC-0001",
      "",
      "## 3. FEATURE-0103 · Door",
      "",
      "Depends on: FEATURE-0102 (2.1).",
      "",
      "- [ ] 3.1 Hang it",
      "",
      "## 4. FEATURE-0104 · Roof",
      "",
      "Depends on: FEATURE-0102, FEATURE-0103.",
      "",
      "- [ ] 4.1 Tile it",
      "",
    ].join("\n"),
  );
  write("openspec/changes/add-one/design.md", "# Design\n\n### D1. Thick walls\n");
  write(
    "docs/decisions/DEC-0001-walls.md",
    "---\nid: DEC-0001\ntitle: Walls\nstatus: accepted\ndate: 2026-12-19\ndecided-by: user\n---\n",
  );
  epic("add-two", "EPIC-02", "EPIC-01");
  write(
    "openspec/changes/add-two/tasks.md",
    "# Tasks\n\n## 1. FEATURE-0201 · Garden\n\n- [ ] 1.1 Plant\n",
  );
  epic("add-three", "EPIC-03", "EPIC-02");
}

function graph() {
  return buildGraph(collect(root).entries);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "graph-test-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("parseDepends", () => {
  it("reads IDs, task lists and ranges", () => {
    assert.deepEqual(parseDepends("FEATURE-0102, FEATURE-0108 (8.1–8.3, 8.5), EPIC-01."), [
      { id: "FEATURE-0102", tasks: [] },
      { id: "FEATURE-0108", tasks: ["8.1", "8.2", "8.3", "8.5"] },
      { id: "EPIC-01", tasks: [] },
    ]);
    assert.deepEqual(parseDepends("FEATURE-0105 (5.3-5.4)"), [
      { id: "FEATURE-0105", tasks: ["5.3", "5.4"] },
    ]);
    assert.deepEqual(parseDepends("none"), []);
  });

  it("rejects prose, bad task numbers and ranges across groups", () => {
    assert.throws(() => parseDepends("the audit log"), /must list FEATURE-NNMM or EPIC-NN/);
    assert.throws(() => parseDepends("FEATURE-0105 (five)"), /bad task number "five"/);
    assert.throws(() => parseDepends("FEATURE-0105 (5.3–6.1)"), /crosses task groups/);
  });

  it("is reported by collect with the file and line", () => {
    seed();
    write(
      "openspec/changes/add-two/tasks.md",
      "# Tasks\n\n## 1. FEATURE-0201 · Garden\n\nDepends on: soon\n\n- [ ] 1.1 Plant\n",
    );
    assert.match(
      collect(root).problems.join("\n"),
      /add-two\/tasks\.md:5: "Depends on:" must list/,
    );
  });
});

describe("buildGraph", () => {
  it("derives each state from the checkboxes and the dependencies", () => {
    seed();
    const nodes = graph();
    const state = (id) => nodes.get(id).state;
    assert.equal(state("FEATURE-0101"), "done");
    assert.equal(state("FEATURE-0102"), "active");
    assert.equal(state("FEATURE-0103"), "ready", "only task 2.1 is needed, and it is done");
    assert.equal(state("FEATURE-0104"), "blocked");
    assert.deepEqual(
      nodes.get("FEATURE-0104").waiting.map((dep) => dep.id),
      ["FEATURE-0102", "FEATURE-0103"],
    );
    assert.equal(state("EPIC-01"), "active");
    assert.equal(state("FEATURE-0201"), "blocked", "its epic waits for EPIC-01");
    assert.deepEqual(nodes.get("FEATURE-0201").waiting, [{ id: "EPIC-01", tasks: [] }]);
    assert.equal(state("EPIC-03"), "blocked");
  });

  it("lists what each node blocks", () => {
    seed();
    const nodes = graph();
    assert.deepEqual(nodes.get("FEATURE-0102").blocks, ["FEATURE-0103", "FEATURE-0104"]);
    assert.deepEqual(nodes.get("EPIC-01").blocks, ["EPIC-02"]);
  });

  it("counts an epic done when every feature is done, or when it is archived", () => {
    seed();
    write(
      "openspec/changes/add-one/tasks.md",
      "# Tasks\n\n## 1. FEATURE-0101 · Base\n\n- [x] 1.1 Lay it\n",
    );
    let nodes = graph();
    assert.equal(nodes.get("EPIC-01").state, "done");
    assert.equal(nodes.get("FEATURE-0201").state, "ready");
    assert.equal(nodes.get("EPIC-03").state, "blocked");

    rmSync(join(root, "openspec/changes/add-two"), { recursive: true });
    epic("archive/2026-12-19-add-two", "EPIC-02", "EPIC-01");
    nodes = graph();
    assert.equal(nodes.get("EPIC-02").state, "done");
    assert.equal(nodes.get("EPIC-03").state, "planned", "no tasks.md yet and nothing to wait for");
  });
});

describe("checkGraph", () => {
  it("passes the seed", () => {
    seed();
    assert.deepEqual(checkGraph(graph()), []);
  });

  it("reports unknown IDs, unknown task numbers and wrong kinds", () => {
    seed();
    write(
      "openspec/changes/add-two/tasks.md",
      [
        "## 1. FEATURE-0201 · Garden",
        "",
        "Depends on: FEATURE-0199, FEATURE-0102 (2.9), EPIC-02, EPIC-01 (1.1).",
        "",
        "- [ ] 1.1 Plant",
        "",
      ].join("\n"),
    );
    epic("add-three", "EPIC-03", "FEATURE-0201");
    const problems = checkGraph(graph()).join("\n");
    assert.match(problems, /FEATURE-0201 depends on unknown FEATURE-0199/);
    assert.match(problems, /FEATURE-0102 has no task 2\.9/);
    assert.match(problems, /FEATURE-0201 depends on its own epic EPIC-02/);
    assert.match(problems, /task numbers are only allowed on a feature, not EPIC-01/);
    assert.match(problems, /an epic's depends lists epics only, not FEATURE-0201/);
  });

  it("reports a cycle once, through features and through epics", () => {
    seed();
    write(
      "openspec/changes/add-one/tasks.md",
      [
        "## 1. FEATURE-0101 · Base",
        "",
        "Depends on: FEATURE-0102.",
        "",
        "- [ ] 1.1 x",
        "",
        "## 2. FEATURE-0102 · Walls",
        "",
        "Depends on: FEATURE-0101.",
        "",
        "- [ ] 2.1 y",
        "",
        "## 3. FEATURE-0103 · Pipes",
        "",
        "Depends on: FEATURE-0201.",
        "",
        "- [ ] 3.1 z",
        "",
      ].join("\n"),
    );
    const problems = checkGraph(graph());
    assert.ok(problems.includes("dependency cycle: FEATURE-0101 → FEATURE-0102 → FEATURE-0101"));
    assert.ok(
      problems.includes("dependency cycle: EPIC-01 → FEATURE-0103 → FEATURE-0201 → EPIC-01"),
      problems.join("\n"),
    );
    assert.equal(problems.filter((p) => p.includes("FEATURE-0101 → FEATURE-0102")).length, 1);
  });

  it("runs as part of check", () => {
    seed();
    epic("add-three", "EPIC-03", "EPIC-09");
    assert.match(check(root).problems.join("\n"), /EPIC-03 depends on unknown EPIC-09/);
  });
});

describe("views", () => {
  it("lists in progress, ready and blocked features", () => {
    seed();
    const text = renderNext(graph());
    assert.match(text, /In progress:\n {2}FEATURE-0102 \[active 1\/2\] Walls\n/);
    assert.match(text, /Ready to start:\n {2}FEATURE-0103 \[ready 0\/1\] Door\n/);
    assert.match(
      text,
      /FEATURE-0104 \[blocked 0\/1\] Roof {2}waits for FEATURE-0102, FEATURE-0103/,
    );
    assert.match(text, /FEATURE-0201 \[blocked 0\/1\] Garden {2}waits for EPIC-01/);
  });

  it("prints the chain above and below one ID, and every epic without one", () => {
    seed();
    const nodes = graph();
    const chain = renderGraph(nodes, "FEATURE-0103");
    assert.match(
      chain,
      /Needs:\n {2}FEATURE-0102 \[active 1\/2\] Walls \(tasks 2\.1\)\n {4}FEATURE-0101/,
    );
    assert.match(chain, /Unblocks:\n {2}FEATURE-0104 \[blocked 0\/1\] Roof\n/);
    assert.match(renderGraph(nodes), /EPIC-02 \[blocked 0\/1\] add-two {2}after EPIC-01/);
    assert.equal(renderGraph(nodes, "FEATURE-0999"), null);
  });

  it("writes a brief with open tasks and the cited documents", () => {
    seed();
    const { entries } = collect(root);
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    const brief = renderBrief(buildGraph(entries), "FEATURE-0102", {
      resolve: (id) => byId.get(id),
    });
    assert.match(brief, /Open tasks \(1 of 2\):\n {2}- \[ \] 2\.2 South wall/);
    assert.doesNotMatch(brief, /North wall/);
    assert.match(brief, /DEC-0001 Walls {2}docs\/decisions\/DEC-0001-walls\.md:1/);
    assert.match(brief, /EPIC-01\/D1 Thick walls {2}openspec\/changes\/add-one\/design\.md:3/);
    assert.match(brief, /Blocks:\n {2}FEATURE-0103/);
    const blocked = renderBrief(buildGraph(entries), "FEATURE-0104");
    assert.match(blocked, /Blocked: waits for FEATURE-0102, FEATURE-0103\./);
    assert.equal(renderBrief(buildGraph(entries), "EPIC-01"), null);
  });

  it("draws Mermaid graphs coloured by state", () => {
    seed();
    const page = renderFeaturesPage(graph());
    assert.match(page, /```mermaid\nflowchart LR\n/);
    assert.match(page, / {2}EPIC_01 --> EPIC_02\n/);
    assert.match(page, / {2}FEATURE_0102 -->\|2\.1\| FEATURE_0103\n/);
    assert.match(page, /FEATURE_0104\["FEATURE-0104<br\/>Roof<br\/>blocked 0\/1"\]:::blocked/);
    assert.match(page, /classDef done /);
  });

  it("adds state and dependency columns to the index", () => {
    seed();
    const index = renderIndex(collect(root).entries);
    assert.match(
      index,
      /\| Walls \| EPIC-01 \| 1\/2 \| active \| FEATURE-0101 \| FEATURE-0103, FEATURE-0104 \|/,
    );
    assert.match(
      index,
      /\| Door \| EPIC-01 \| todo \| ready \| FEATURE-0102 \(2\.1\) \| FEATURE-0104 \|/,
    );
    assert.match(index, /\| `add-two` \| blocked \| EPIC-01 \|/);
  });

  it("lays the board out by depth inside each epic and keeps the data inert", () => {
    seed();
    const data = graphData(graph());
    const depth = layout(data);
    assert.equal(depth.get("FEATURE-0101"), 0);
    assert.equal(depth.get("FEATURE-0103"), 2);
    assert.equal(depth.get("FEATURE-0104"), 3);
    assert.equal(depth.get("FEATURE-0201"), 0);
    data[0].title = "</script><script>alert(1)</script>";
    const html = renderBoard(data, { generated: "now" });
    assert.ok(!html.includes("</script><script>alert(1)"));
    assert.match(html, /^<!doctype html>/);
  });
});
