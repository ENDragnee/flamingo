// The feature tracker: which epics and features depend on which, and the
// state each one is in, derived from the tasks.md checkboxes. Dependencies are
// declared as a "Depends on:" line under a feature heading and as `depends:` in
// an epic's README.md frontmatter (docs/README.md, "Tracking features").

/**
 * States, in the order a feature moves through them.
 * - done: every task is ticked (or the epic is archived)
 * - active: some tasks are ticked
 * - ready: nothing ticked yet and everything it depends on is done
 * - blocked: nothing ticked yet and something it depends on is not done
 * - planned: an epic with no tasks.md yet
 */
export const STATES = ["done", "active", "ready", "blocked", "planned"];

const byNumber = (a, b) => a.localeCompare(b, "en", { numeric: true });

/**
 * Builds the dependency graph from collected entries. Every node carries its
 * state, its own declared dependencies (`depends`), the dependencies it gets
 * from its epic (`inherited`), what is still missing (`waiting`) and the nodes
 * that name it (`blocks`).
 */
export function buildGraph(entries) {
  const nodes = new Map();
  for (const entry of entries) {
    if (entry.kind !== "EPIC" && entry.kind !== "FEATURE") continue;
    nodes.set(entry.id, {
      id: entry.id,
      kind: entry.kind,
      title: entry.title,
      file: entry.file,
      line: entry.line,
      epic: entry.kind === "EPIC" ? entry.id : entry.epic,
      change: entry.change,
      archived: entry.status === "archived",
      heading: entry.heading,
      tasks: entry.tasks ?? [],
      intro: entry.intro ?? "",
      depends: entry.depends ?? [],
      features: [],
      blocks: [],
    });
  }
  for (const node of nodes.values()) {
    if (node.kind === "FEATURE") nodes.get(node.epic)?.features.push(node.id);
  }
  for (const node of nodes.values()) {
    node.features.sort(byNumber);
    node.inherited = node.kind === "FEATURE" ? (nodes.get(node.epic)?.depends ?? []) : [];
    for (const dep of node.depends) nodes.get(dep.id)?.blocks.push(node.id);
  }
  for (const node of nodes.values()) node.blocks.sort(byNumber);

  const done = new Map();
  const isDone = (id, seen = new Set()) => {
    if (done.has(id)) return done.get(id);
    const node = nodes.get(id);
    if (!node || seen.has(id)) return false;
    seen.add(id);
    const result =
      node.kind === "EPIC"
        ? node.archived || (node.features.length > 0 && node.features.every((f) => isDone(f, seen)))
        : node.tasks.length > 0 && node.tasks.every((task) => task.done);
    done.set(id, result);
    return result;
  };
  const satisfied = (dep) => {
    const target = nodes.get(dep.id);
    if (!target) return false;
    if (!dep.tasks.length) return isDone(dep.id);
    if (target.kind === "EPIC" && target.archived) return true;
    return dep.tasks.every((number) => target.tasks.find((task) => task.number === number)?.done);
  };

  for (const node of nodes.values()) {
    node.waiting = [...node.inherited, ...node.depends].filter((dep) => !satisfied(dep));
    const ticked =
      node.kind === "EPIC" ? node.features.some((f) => started(nodes.get(f))) : started(node);
    node.progress =
      node.kind === "EPIC"
        ? { done: node.features.filter((f) => isDone(f)).length, total: node.features.length }
        : { done: node.tasks.filter((task) => task.done).length, total: node.tasks.length };
    node.state = isDone(node.id)
      ? "done"
      : ticked
        ? "active"
        : node.waiting.length
          ? "blocked"
          : node.kind === "EPIC" && !node.features.length
            ? "planned"
            : "ready";
  }
  return nodes;
}

function started(node) {
  return node.tasks.some((task) => task.done);
}

/** Problems in the dependency data: unknown or wrong IDs, unknown task numbers, cycles. */
export function checkGraph(nodes) {
  const problems = [];
  const where = (node) => `${node.file}:${node.line}`;
  for (const node of nodes.values()) {
    for (const dep of node.depends) {
      const target = nodes.get(dep.id);
      if (!target) {
        problems.push(`${where(node)}: ${node.id} depends on unknown ${dep.id}`);
        continue;
      }
      if (dep.id === node.id) problems.push(`${where(node)}: ${node.id} depends on itself`);
      if (node.kind === "EPIC" && target.kind !== "EPIC")
        problems.push(`${where(node)}: an epic's depends lists epics only, not ${dep.id}`);
      if (node.kind === "FEATURE" && dep.id === node.epic)
        problems.push(`${where(node)}: ${node.id} depends on its own epic ${dep.id}`);
      if (dep.tasks.length && target.kind !== "FEATURE")
        problems.push(`${where(node)}: task numbers are only allowed on a feature, not ${dep.id}`);
      for (const number of dep.tasks) {
        if (target.kind === "FEATURE" && !target.tasks.some((task) => task.number === number))
          problems.push(`${where(node)}: ${dep.id} has no task ${number}`);
      }
    }
  }
  for (const cycle of findCycles(nodes)) {
    problems.push(`dependency cycle: ${cycle.join(" → ")}`);
  }
  return problems;
}

/**
 * Edges a node must wait for: its own dependencies, its epic's dependencies
 * (for a feature) and its features (for an epic, which is done when they are).
 */
function edges(nodes, node) {
  const out = [...node.depends, ...node.inherited].map((dep) => dep.id);
  if (node.kind === "EPIC") out.push(...node.features);
  return out.filter((id) => nodes.has(id) && id !== node.id);
}

/** Each distinct cycle once, starting from its smallest ID. */
export function findCycles(nodes) {
  const cycles = new Map();
  const state = new Map();
  const stack = [];
  const visit = (id) => {
    state.set(id, "open");
    stack.push(id);
    for (const next of edges(nodes, nodes.get(id))) {
      if (state.get(next) === "open") {
        const cycle = stack.slice(stack.indexOf(next));
        const start = cycle.indexOf(cycle.toSorted(byNumber)[0]);
        const ordered = [...cycle.slice(start), ...cycle.slice(0, start)];
        cycles.set(ordered.join(" "), [...ordered, ordered[0]]);
      } else if (!state.has(next)) visit(next);
    }
    stack.pop();
    state.set(id, "closed");
  };
  for (const id of [...nodes.keys()].toSorted(byNumber)) if (!state.has(id)) visit(id);
  return [...cycles.values()];
}

function depLabel(dep) {
  return dep.tasks.length ? `${dep.id} (${dep.tasks.join(", ")})` : dep.id;
}

function stateLabel(node) {
  const { done, total } = node.progress;
  const count = total ? ` ${done}/${total}` : "";
  return `[${node.state}${count}]`;
}

/** One line per node: ID, state, title, and what it waits for. */
function nodeLine(node) {
  const waiting = node.waiting.length ? `  waits for ${node.waiting.map(depLabel).join(", ")}` : "";
  return `${node.id} ${stateLabel(node)} ${node.title}${waiting}`;
}

/**
 * Text for `pnpm docs:graph`. With no ID: every epic with its features in
 * order, each with what it depends on and blocks. With an ID: the chain above
 * it (what it needs, recursively) and below it (what it unblocks).
 */
export function renderGraph(nodes, id) {
  if (!id) {
    const lines = [];
    const epics = [...nodes.values()]
      .filter((n) => n.kind === "EPIC")
      .toSorted((a, b) => byNumber(a.id, b.id));
    for (const epic of epics) {
      const deps = epic.depends.length ? `  after ${epic.depends.map(depLabel).join(", ")}` : "";
      lines.push(`${epic.id} ${stateLabel(epic)} ${epic.change}${deps}`);
      for (const featureId of epic.features) {
        const feature = nodes.get(featureId);
        const parts = [];
        if (feature.depends.length) parts.push(`needs ${feature.depends.map(depLabel).join(", ")}`);
        if (feature.blocks.length) parts.push(`blocks ${feature.blocks.join(", ")}`);
        lines.push(
          `  ${feature.id} ${stateLabel(feature)} ${feature.title}${parts.length ? `\n      ${parts.join("; ")}` : ""}`,
        );
      }
      lines.push("");
    }
    return lines.join("\n");
  }

  const node = nodes.get(id);
  if (!node) return null;
  const lines = [nodeLine(node), `  ${node.file}:${node.line}`, "", "Needs:"];
  // A node already printed with its own chain is shown again as "…" only.
  const printed = new Set([id]);
  const up = (current, depth) => {
    const deps = [...current.depends, ...(depth === 1 ? current.inherited : [])];
    for (const dep of deps) {
      const target = nodes.get(dep.id);
      if (!target) continue;
      const label = dep.tasks.length ? ` (tasks ${dep.tasks.join(", ")})` : "";
      const again = printed.has(dep.id);
      lines.push(
        `${"  ".repeat(depth)}${target.id} ${stateLabel(target)} ${target.title}${label}${again && edgesOf(target) ? " …" : ""}`,
      );
      if (!again) {
        printed.add(dep.id);
        up(target, depth + 1);
      }
    }
  };
  const edgesOf = (target) => target.depends.length > 0;
  up(node, 1);
  if (lines.at(-1) === "Needs:") lines.push("  nothing");
  lines.push("", "Unblocks:");
  printed.clear();
  printed.add(id);
  const down = (current, depth) => {
    for (const nextId of current.blocks) {
      const target = nodes.get(nextId);
      const again = printed.has(nextId);
      lines.push(
        `${"  ".repeat(depth)}${target.id} ${stateLabel(target)} ${target.title}${again && target.blocks.length ? " …" : ""}`,
      );
      if (!again) {
        printed.add(nextId);
        down(target, depth + 1);
      }
    }
  };
  down(node, 1);
  if (lines.at(-1) === "Unblocks:") lines.push("  nothing");
  if (node.kind === "EPIC") {
    lines.push("", "Features:");
    for (const featureId of node.features) lines.push(`  ${nodeLine(nodes.get(featureId))}`);
  }
  return `${lines.join("\n")}\n`;
}

/** Text for `pnpm docs:next`: what is in progress, what can start, what is waiting. */
export function renderNext(nodes) {
  const features = [...nodes.values()]
    .filter((n) => n.kind === "FEATURE")
    .toSorted((a, b) => byNumber(a.id, b.id));
  const group = (state) => features.filter((n) => n.state === state);
  const lines = [];
  const section = (title, items) => {
    lines.push(`${title}:`);
    if (!items.length) lines.push("  none");
    for (const node of items) lines.push(`  ${nodeLine(node)}`);
    lines.push("");
  };
  section("In progress", group("active"));
  section("Ready to start", group("ready"));
  section("Blocked", group("blocked"));
  lines.push("Brief for one feature: pnpm docs:next FEATURE-NNMM");
  return `${lines.join("\n")}\n`;
}

/**
 * Text for `pnpm docs:next FEATURE-NNMM`: everything a session needs to pick
 * the feature up. `resolve(id)` gives a cited ID's title and file:line.
 */
export function renderBrief(nodes, id, { resolve, epicDir } = {}) {
  const node = nodes.get(id);
  if (!node || node.kind !== "FEATURE") return null;
  const epic = nodes.get(node.epic);
  const lines = [`${node.id} · ${node.title}  ${stateLabel(node)}`, `  ${node.file}:${node.line}`];
  if (node.waiting.length) {
    lines.push("", `Blocked: waits for ${node.waiting.map(depLabel).join(", ")}.`);
  }
  lines.push("", `Epic: ${epic.id} ${epic.title} (${epic.change})`);
  if (epicDir) lines.push(`  Read first: ${epicDir}/proposal.md, design.md and specs/`);
  lines.push("", "Depends on:");
  const deps = [...node.inherited, ...node.depends];
  if (!deps.length) lines.push("  nothing");
  for (const dep of deps) {
    const target = nodes.get(dep.id);
    if (!target) continue;
    const from = node.inherited.includes(dep) ? " (from the epic)" : "";
    const need = dep.tasks.length
      ? ` tasks ${dep.tasks
          .map((n) => `${n}${target.tasks.find((t) => t.number === n)?.done ? " ✓" : ""}`)
          .join(", ")}`
      : "";
    lines.push(`  ${target.id} ${stateLabel(target)} ${target.title}${need}${from}`);
  }
  lines.push("", "Blocks:");
  if (!node.blocks.length) lines.push("  nothing");
  for (const blocked of node.blocks) lines.push(`  ${nodeLine(nodes.get(blocked))}`);

  const open = node.tasks.filter((task) => !task.done);
  lines.push("", `Open tasks (${open.length} of ${node.tasks.length}):`);
  for (const task of open) lines.push(`  - [ ] ${task.number} ${task.text}`);

  if (resolve) {
    const text = [node.intro ?? "", ...open.map((t) => t.text)].join("\n");
    const cited = new Set();
    for (const match of text.matchAll(/\b(DEC-\d{4}|ARCH-\d{3}|EPIC-\d{2}\/D\d+|Q-\d{2})\b/g))
      cited.add(match[1]);
    for (const match of text.matchAll(/design\.md ((?:D\d+(?:, | and )?)+)/g)) {
      for (const number of match[1].match(/D\d+/g)) cited.add(`${node.epic}/${number}`);
    }
    const found = [...cited].toSorted(byNumber).map(resolve).filter(Boolean);
    if (found.length) {
      lines.push("", "Cited:");
      for (const item of found) lines.push(`  ${item.id} ${item.title}  ${item.file}:${item.line}`);
    }
  }
  lines.push(
    "",
    "When a task is done, tick it in tasks.md, update STATUS.md and run pnpm docs:index.",
  );
  return `${lines.join("\n")}\n`;
}

const MERMAID_CLASS = {
  done: "fill:#d3f9d8,stroke:#2b8a3e",
  active: "fill:#fff3bf,stroke:#e67700",
  ready: "fill:#d0ebff,stroke:#1971c2",
  blocked: "fill:#f1f3f5,stroke:#868e96,color:#868e96",
  planned: "fill:#fff,stroke:#adb5bd,stroke-dasharray:4",
};

function mermaidId(id) {
  return id.replace("-", "_");
}

function mermaidText(text) {
  return text.replaceAll('"', "'");
}

/** docs/FEATURES.md: the epic chain and each epic's feature chain, as Mermaid graphs. */
export function renderFeaturesPage(nodes) {
  const all = [...nodes.values()].toSorted((a, b) => byNumber(a.id, b.id));
  const epics = all.filter((n) => n.kind === "EPIC");
  const classes = Object.entries(MERMAID_CLASS).map(
    ([state, style]) => `  classDef ${state} ${style}`,
  );
  const nodeDef = (node, label) =>
    `  ${mermaidId(node.id)}["${mermaidText(label)}"]:::${node.state}`;

  const lines = [
    "# Features",
    "",
    "Generated by `pnpm docs:index` from the `Depends on:` lines in each `tasks.md` and the `depends:` frontmatter of each epic; do not edit by hand. States come from the task checkboxes. `pnpm docs:graph`, `pnpm docs:next` and `pnpm docs:board` show the same data. How it works is in [README.md](README.md#tracking-features).",
    "",
    "Legend: done (green), active (yellow), ready (blue), blocked (grey), planned (dashed).",
    "",
    "## Epics",
    "",
    "```mermaid",
    "flowchart LR",
    ...epics.map((epic) => {
      const { done, total } = epic.progress;
      return nodeDef(
        epic,
        `${epic.id}<br/>${epic.change}<br/>${epic.state}${total ? ` ${done}/${total}` : ""}`,
      );
    }),
    ...epics.flatMap((epic) =>
      epic.depends.map((dep) => `  ${mermaidId(dep.id)} --> ${mermaidId(epic.id)}`),
    ),
    ...classes,
    "```",
    "",
  ];

  for (const epic of epics.filter((e) => e.features.length)) {
    const features = epic.features.map((id) => nodes.get(id));
    const outside = new Map();
    const arrows = [];
    for (const feature of features) {
      for (const dep of feature.depends) {
        const target = nodes.get(dep.id);
        if (!target) continue;
        if (target.epic !== epic.id) outside.set(target.id, target);
        const label = dep.tasks.length ? `|${dep.tasks.join(", ")}|` : "";
        arrows.push(`  ${mermaidId(target.id)} -->${label} ${mermaidId(feature.id)}`);
      }
    }
    lines.push(
      `## ${epic.id} · ${epic.change}`,
      "",
      "```mermaid",
      "flowchart LR",
      ...[...outside.values()].map((target) =>
        nodeDef(target, `${target.id}<br/>${target.title}<br/>${target.state}`),
      ),
      ...features.map((feature) => {
        const { done, total } = feature.progress;
        return nodeDef(
          feature,
          `${feature.id}<br/>${feature.title}<br/>${feature.state}${total ? ` ${done}/${total}` : ""}`,
        );
      }),
      ...arrows,
      ...classes,
      "```",
      "",
    );
  }
  return lines.join("\n");
}

/** Plain data for the board page. */
export function graphData(nodes) {
  return [...nodes.values()]
    .toSorted((a, b) => byNumber(a.id, b.id))
    .map((node) => ({
      id: node.id,
      kind: node.kind,
      title: node.title,
      epic: node.epic,
      change: node.change,
      file: node.file,
      line: node.line,
      state: node.state,
      progress: node.progress,
      depends: node.depends,
      inherited: node.inherited,
      waiting: node.waiting,
      blocks: node.blocks,
      features: node.features,
      tasks: node.tasks.map(({ number, done, text }) => ({ number, done, text })),
    }));
}
