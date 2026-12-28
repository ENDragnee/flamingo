// The documentation index: finds every numbered document (decisions,
// architecture, epics, features, epic design decisions and open questions),
// checks that IDs and links hold together, and renders docs/INDEX.md.
// The ID scheme is described in docs/README.md.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { buildGraph, checkGraph, graphData, trackCounts } from "./graph.mjs";

/**
 * Who does a task: `backend` (data, use cases, API, jobs), `frontend`
 * (screens, components, browser behaviour) or `shared` (both, such as a final
 * all-green run). Written as `- [ ] 2.3 [backend] …`; every task needs one.
 */
export const TRACKS = ["backend", "frontend", "shared"];

export const STATUSES = {
  DEC: ["proposed", "accepted", "superseded", "rejected"],
  ARCH: ["draft", "current", "outdated"],
};

const REQUIRED = {
  DEC: ["id", "title", "status", "date", "decided-by"],
  ARCH: ["id", "title", "status", "updated"],
  EPIC: ["id", "title"],
};

/** Every reference form a document may use, in one pattern. */
export const ID_PATTERN =
  /\b(DEC-\d{4}|ARCH-\d{3}|EPIC-\d{2}\/D\d+|EPIC-\d{2}|FEATURE-\d{4}|Q-\d{2})\b/g;

/** Folders that hold no project documentation. */
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  ".turbo",
  "dist",
  "generated",
  "idea-board",
  ".agents",
  ".claude",
  "templates",
]);

/**
 * Reads a `---` block of `key: value` lines at the top of a file. Values may
 * be a plain string or a `[a, b]` list. Returns `null` when there is none.
 */
export function parseFrontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) return null;
  const data = {};
  for (const line of match[1].split("\n")) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const pair = /^([a-z][a-z-]*):\s*(.*)$/.exec(line);
    if (!pair) throw new Error(`bad frontmatter line: ${line}`);
    const [, key, raw] = pair;
    const value = raw.trim();
    data[key] = value.startsWith("[")
      ? value
          .replace(/^\[|\]$/g, "")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
      : value;
  }
  return data;
}

export function slugify(title) {
  return title
    .toLowerCase()
    .replace(/[`'"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60)
    .replace(/-$/, "");
}

/** The next free number for a kind, padded the way its IDs are. */
export function nextId(kind, entries) {
  const width = kind === "DEC" ? 4 : 3;
  const used = entries
    .filter((entry) => entry.kind === kind)
    .map((entry) => Number(entry.id.slice(kind.length + 1)));
  const next = used.length ? Math.max(...used) + 1 : 1;
  return `${kind}-${String(next).padStart(width, "0")}`;
}

function listFiles(dir, filter) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(filter)
    .toSorted()
    .map((name) => join(dir, name));
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

/** Every change folder: active ones and archived ones. */
function changeDirs(root) {
  const changes = join(root, "openspec/changes");
  if (!existsSync(changes)) return [];
  const dirs = [];
  for (const name of readdirSync(changes).toSorted()) {
    const path = join(changes, name);
    if (!statSync(path).isDirectory()) continue;
    if (name === "archive") {
      for (const archived of readdirSync(path).toSorted()) {
        const archivedPath = join(path, archived);
        if (statSync(archivedPath).isDirectory()) dirs.push(archivedPath);
      }
    } else {
      dirs.push(path);
    }
  }
  return dirs;
}

/**
 * Reads the list after "Depends on:": IDs separated by commas, each optionally
 * followed by the task numbers it needs, as `FEATURE-0108 (8.1–8.3, 8.5)`. A
 * trailing full stop is allowed. Without task numbers the whole feature (or
 * every feature of an epic) must be done.
 */
export function parseDepends(text) {
  const rest = text.trim().replace(/\.$/, "");
  if (rest === "—" || rest === "none") return [];
  const items = [];
  const pattern = /\s*(FEATURE-\d{4}|EPIC-\d{2})(?:\s*\(([^)]*)\))?\s*(?:,|$)/y;
  let index = 0;
  while (index < rest.length) {
    pattern.lastIndex = index;
    const match = pattern.exec(rest);
    if (!match) throw new Error(`"Depends on:" must list FEATURE-NNMM or EPIC-NN IDs: ${text}`);
    const tasks = [];
    for (const part of (match[2] ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)) {
      const range = /^(\d+)\.(\d+)(?:\s*[-–]\s*(\d+)\.(\d+))?$/.exec(part);
      if (!range) throw new Error(`"Depends on:" has a bad task number "${part}"`);
      const [, group, from, toGroup, to] = range;
      if (toGroup !== undefined && toGroup !== group)
        throw new Error(`"Depends on:" range ${part} crosses task groups`);
      for (let n = Number(from); n <= Number(to ?? from); n++) tasks.push(`${group}.${n}`);
    }
    items.push({ id: match[1], tasks });
    index = pattern.lastIndex;
  }
  return items;
}

/**
 * Collects every numbered document under `root`. Problems found while reading
 * (a missing field, a bad heading) are returned beside the entries so the
 * check can report them all at once.
 */
export function collect(root) {
  const entries = [];
  const problems = [];
  const rel = (path) => relative(root, path);

  const frontmatterDocs = [
    { kind: "DEC", dir: "docs/decisions", pattern: /^DEC-\d{4}-[a-z0-9-]+\.md$/ },
    { kind: "ARCH", dir: "docs/architecture", pattern: /^ARCH-\d{3}-[a-z0-9-]+\.md$/ },
  ];
  for (const { kind, dir, pattern } of frontmatterDocs) {
    for (const path of listFiles(join(root, dir), (name) => name.startsWith(`${kind}-`))) {
      const file = rel(path);
      const name = file.split("/").pop();
      if (!pattern.test(name)) {
        problems.push(`${file}: file name must be ${kind}-<number>-<slug>.md`);
        continue;
      }
      let data;
      try {
        data = parseFrontmatter(readFileSync(path, "utf8"));
      } catch (error) {
        problems.push(`${file}: ${error.message}`);
        continue;
      }
      if (!data) {
        problems.push(`${file}: no frontmatter`);
        continue;
      }
      for (const key of REQUIRED[kind]) {
        if (!data[key]) problems.push(`${file}: frontmatter is missing "${key}"`);
      }
      if (data.id && !name.startsWith(`${data.id}-`)) {
        problems.push(`${file}: id ${data.id} does not match the file name`);
      }
      if (data.status && !STATUSES[kind].includes(data.status)) {
        problems.push(
          `${file}: status "${data.status}" is not one of ${STATUSES[kind].join(", ")}`,
        );
      }
      entries.push({
        kind,
        id: data.id ?? name.slice(0, name.indexOf("-", kind.length + 1)),
        title: data.title ?? "",
        status: data.status ?? "",
        file,
        line: 1,
        data,
      });
    }
  }

  for (const dir of changeDirs(root)) {
    const change = dir.split("/").pop();
    const readme = join(dir, "README.md");
    if (!existsSync(readme)) {
      problems.push(`${rel(dir)}: no README.md with the epic's id`);
      continue;
    }
    let data;
    try {
      data = parseFrontmatter(readFileSync(readme, "utf8"));
    } catch (error) {
      problems.push(`${rel(readme)}: ${error.message}`);
      continue;
    }
    if (!data?.id || !/^EPIC-\d{2}$/.test(data.id)) {
      problems.push(`${rel(readme)}: frontmatter needs "id: EPIC-NN"`);
      continue;
    }
    for (const key of REQUIRED.EPIC) {
      if (!data[key]) problems.push(`${rel(readme)}: frontmatter is missing "${key}"`);
    }
    const epic = data.id;
    const epicNumber = epic.slice(5);
    const archived = dir.includes("/archive/");
    entries.push({
      kind: "EPIC",
      id: epic,
      title: data.title ?? "",
      status: archived ? "archived" : "active",
      file: rel(readme),
      line: 1,
      change,
      data,
      depends: (Array.isArray(data.depends)
        ? data.depends
        : data.depends
          ? [data.depends]
          : []
      ).map((id) => ({ id, tasks: [] })),
    });

    const tasksFile = join(dir, "tasks.md");
    if (existsSync(tasksFile)) {
      const text = readFileSync(tasksFile, "utf8");
      for (const match of text.matchAll(/^## (\d+)\. (.+)$/gm)) {
        const [, group, rest] = match;
        const feature = /^(FEATURE-\d{4}) · (.+)$/.exec(rest);
        const line = lineOf(text, match.index);
        if (!feature) {
          problems.push(
            `${rel(tasksFile)}:${line}: heading must read "## ${group}. FEATURE-${epicNumber}${group.padStart(2, "0")} · <title>"`,
          );
          continue;
        }
        const expected = `FEATURE-${epicNumber}${group.padStart(2, "0")}`;
        if (feature[1] !== expected) {
          problems.push(
            `${rel(tasksFile)}:${line}: ${feature[1]} should be ${expected} (epic ${epicNumber}, group ${group})`,
          );
        }
        const body = text.slice(match.index).split(/\n## /)[0];
        const tasks = [];
        for (const task of body.matchAll(/^- \[([ x])\] (\d+\.\d+) (?:\[([a-z-]+)\] )?(.*)$/gm)) {
          const [, box, number, track, text] = task;
          const taskLine = line + lineOf(body, task.index) - 1;
          if (track && !TRACKS.includes(track)) {
            problems.push(
              `${rel(tasksFile)}:${taskLine}: track [${track}] is not one of ${TRACKS.join(", ")}`,
            );
          } else if (!track) {
            problems.push(
              `${rel(tasksFile)}:${taskLine}: task ${number} needs a track: [${TRACKS.join("], [")}]`,
            );
          }
          tasks.push({ number, done: box === "x", track: track ?? "", text, line: taskLine });
        }
        const total = (body.match(/^- \[[ x]\]/gm) ?? []).length;
        const done = (body.match(/^- \[x\]/gm) ?? []).length;
        let depends = [];
        const dependsLine = /^Depends on: (.*)$/m.exec(body);
        if (dependsLine) {
          try {
            depends = parseDepends(dependsLine[1]);
          } catch (error) {
            problems.push(
              `${rel(tasksFile)}:${line + lineOf(body, dependsLine.index) - 1}: ${error.message}`,
            );
          }
        }
        const status =
          total === 0
            ? "empty"
            : done === total
              ? "done"
              : done === 0
                ? "todo"
                : `${done}/${total}`;
        entries.push({
          kind: "FEATURE",
          id: feature[1],
          title: feature[2],
          status,
          file: rel(tasksFile),
          line,
          epic,
          heading: `${group}. ${rest}`,
          tasks,
          depends,
          intro: body.split("\n").slice(1).join("\n").split(/^- \[/m)[0].trim(),
        });
      }
    }

    const design = join(dir, "design.md");
    if (existsSync(design)) {
      const text = readFileSync(design, "utf8");
      for (const match of text.matchAll(/^### (D\d+)\. (.+)$/gm)) {
        const [, number, title] = match;
        entries.push({
          kind: "DESIGN",
          id: `${epic}/${number}`,
          title,
          status: "",
          file: rel(design),
          line: lineOf(text, match.index),
          epic,
          heading: `${number}. ${title}`,
        });
      }
    }
  }

  const statusFile = join(root, "STATUS.md");
  if (existsSync(statusFile)) {
    const text = readFileSync(statusFile, "utf8");
    for (const match of text.matchAll(/^\| (Q-\d{2}) \| ([^|]+) \|/gm)) {
      entries.push({
        kind: "Q",
        id: match[1],
        title: match[2].trim(),
        status: "open",
        file: "STATUS.md",
        line: lineOf(text, match.index),
      });
    }
  }

  return { entries, problems };
}

/** Markdown files whose IDs and links are checked. */
export function documentFiles(root) {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).toSorted()) {
      if (SKIP_DIRS.has(name)) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".md")) files.push(path);
    }
  };
  for (const top of ["docs", "openspec", "packages", "apps"]) {
    if (existsSync(join(root, top))) walk(join(root, top));
  }
  for (const name of ["AGENTS.md", "README.md", "STATUS.md"]) {
    if (existsSync(join(root, name))) files.push(join(root, name));
  }
  return files;
}

/**
 * Blanks out frontmatter (its references are checked field by field) and
 * fenced and inline code (examples), keeping line numbers.
 */
function prose(text) {
  return text
    .replace(/^---\n[\s\S]*?\n---\n/, (block) => block.replace(/[^\n]/g, " "))
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/`[^`\n]*`/g, (span) => " ".repeat(span.length));
}

export function check(root, { index, features } = {}) {
  const { entries, problems } = collect(root);
  const byId = new Map();
  for (const entry of entries) {
    const earlier = byId.get(entry.id);
    if (earlier)
      problems.push(
        `${entry.id} is used twice: ${earlier.file}:${earlier.line} and ${entry.file}:${entry.line}`,
      );
    else byId.set(entry.id, entry);
  }

  for (const entry of entries.filter((item) => item.kind === "DEC")) {
    const { data } = entry;
    for (const other of data.supersedes ?? []) {
      const target = byId.get(other);
      if (!target) problems.push(`${entry.file}: supersedes unknown ${other}`);
      else if (!(target.data["superseded-by"] ?? []).includes(entry.id)) {
        problems.push(
          `${target.file}: superseded by ${entry.id}, but its "superseded-by" does not say so`,
        );
      }
    }
    for (const other of data["superseded-by"] ?? []) {
      if (!byId.has(other)) problems.push(`${entry.file}: superseded by unknown ${other}`);
    }
    if (data.status === "superseded" && !(data["superseded-by"] ?? []).length) {
      problems.push(`${entry.file}: status is superseded, but "superseded-by" is empty`);
    }
    for (const epic of data.epics ?? []) {
      if (!byId.has(epic)) problems.push(`${entry.file}: epics lists unknown ${epic}`);
    }
  }

  for (const path of documentFiles(root)) {
    const file = relative(root, path);
    const text = prose(readFileSync(path, "utf8"));
    for (const match of text.matchAll(ID_PATTERN)) {
      if (!byId.has(match[1]))
        problems.push(`${file}:${lineOf(text, match.index)}: unknown ${match[1]}`);
    }
    for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = match[1];
      if (/^[a-z]+:/i.test(target) || target.startsWith("#")) continue;
      const clean = decodeURI(target.split("#")[0]);
      if (!existsSync(resolve(dirname(path), clean))) {
        problems.push(`${file}:${lineOf(text, match.index)}: broken link ${target}`);
      }
    }
  }

  problems.push(...checkGraph(buildGraph(entries)));

  const packagesDoc = join(root, "docs/mappings/packages.md");
  if (existsSync(packagesDoc)) {
    const listed = readFileSync(packagesDoc, "utf8");
    for (const name of workspacePackages(root)) {
      if (!listed.includes(`\`${name}\``))
        problems.push(`docs/mappings/packages.md: ${name} is not listed`);
    }
  }

  if (index !== undefined) {
    const indexFile = join(root, "docs/INDEX.md");
    const current = existsSync(indexFile) ? readFileSync(indexFile, "utf8") : "";
    if (current !== index) problems.push("docs/INDEX.md is out of date: run pnpm docs:index");
  }
  if (features !== undefined) {
    const featuresFile = join(root, "docs/FEATURES.md");
    const current = existsSync(featuresFile) ? readFileSync(featuresFile, "utf8") : "";
    if (current !== features) problems.push("docs/FEATURES.md is out of date: run pnpm docs:index");
  }

  return { entries, problems };
}

export function workspacePackages(root) {
  const names = [];
  for (const top of ["apps", "packages"]) {
    for (const dir of listFiles(join(root, top), () => true)) {
      const manifest = join(dir, "package.json");
      if (existsSync(manifest)) names.push(JSON.parse(readFileSync(manifest, "utf8")).name);
    }
  }
  const tests = join(root, "tests/package.json");
  if (existsSync(tests)) names.push(JSON.parse(readFileSync(tests, "utf8")).name);
  return names;
}

function cell(text) {
  return String(text).replaceAll("|", "\\|");
}

/** The anchor GitHub gives a heading. */
export function headingAnchor(heading) {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

/** Renders docs/INDEX.md. Paths are relative to docs/. */
export function renderIndex(entries) {
  const graph = buildGraph(entries);
  const list = (items) => items.map((dep) => dep.id).join(", ") || "—";
  const link = (entry) => {
    const path = relative("docs", entry.file);
    return entry.heading
      ? `[${entry.id}](${path}#${headingAnchor(entry.heading)})`
      : `[${entry.id}](${path})`;
  };
  const section = (heading, kind, columns, row, note) => {
    const items = entries
      .filter((entry) => entry.kind === kind)
      .toSorted((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
    const lines = [`## ${heading}`, ""];
    if (note) lines.push(note, "");
    if (!items.length) return [...lines, "None yet.", ""];
    lines.push(`| ${columns.join(" | ")} |`, `| ${columns.map(() => "---").join(" | ")} |`);
    for (const item of items) lines.push(`| ${row(item).map(cell).join(" | ")} |`);
    return [...lines, ""];
  };
  const epicTitle = new Map(
    entries
      .filter((entry) => entry.kind === "EPIC")
      .map((entry) => [entry.id, entry.data?.change ?? entry.change]),
  );

  return [
    "# Documentation index",
    "",
    "Generated by `pnpm docs:index` from the documents themselves; do not edit by hand. `pnpm docs <ID or words>` finds one entry. The ID scheme is in [README.md](README.md).",
    "",
    ...section(
      "Epics (EPIC)",
      "EPIC",
      ["ID", "Title", "Change", "State", "Depends on"],
      (item) => [
        link(item),
        item.title,
        `\`${item.change}\``,
        item.status === "archived" ? "archived" : graph.get(item.id).state,
        list(graph.get(item.id).depends),
      ],
      "States and the dependency chain are drawn in [FEATURES.md](FEATURES.md).",
    ),
    ...section(
      "Features (FEATURE)",
      "FEATURE",
      ["ID", "Title", "Epic", "Tasks", "Backend · frontend", "State", "Depends on", "Blocks"],
      (item) => {
        const node = graph.get(item.id);
        const deps = node.depends.map((dep) =>
          dep.tasks.length ? `${dep.id} (${dep.tasks.join(", ")})` : dep.id,
        );
        return [
          link(item),
          item.title,
          item.epic,
          item.status,
          trackCounts(node),
          node.state,
          deps.join(", ") || "—",
          node.blocks.join(", ") || "—",
        ];
      },
      "A feature is one numbered task group in an epic's `tasks.md`. Backend and frontend count each track's own tasks plus shared ones.",
    ),
    ...section("Decisions (DEC)", "DEC", ["ID", "Decision", "Status", "Date", "Epics"], (item) => [
      link(item),
      item.title,
      item.status,
      item.data.date,
      (item.data.epics ?? []).join(", ") || "—",
    ]),
    ...section("Architecture (ARCH)", "ARCH", ["ID", "Title", "Status", "Updated"], (item) => [
      link(item),
      item.title,
      item.status,
      item.data.updated,
    ]),
    ...section(
      "Epic design decisions (EPIC-NN/Dn)",
      "DESIGN",
      ["ID", "Decision", "Change"],
      (item) => [link(item), item.title, `\`${epicTitle.get(item.epic)}\``],
      "Choices that matter inside one epic. They live in that epic's `design.md`; anything wider is a DEC.",
    ),
    ...section(
      "Open questions (Q)",
      "Q",
      ["ID", "Question"],
      (item) => [link(item), item.title],
      "Waiting on a decision. They live in [STATUS.md](../STATUS.md); once answered, the answer becomes a DEC and the row goes.",
    ),
  ].join("\n");
}

/** Entries matching an ID exactly, or else whose ID or title contains every word. */
export function find(entries, query) {
  const wanted = query.trim().toUpperCase();
  const exact = entries.filter((entry) => entry.id.toUpperCase() === wanted);
  if (exact.length) return exact;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((entry) => {
    const haystack = `${entry.id} ${entry.title}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

/**
 * Everything the documents say, as one JSON value for tools in other
 * languages (the live board in scripts/board reads it): every entry with its
 * fields and the anchor of its heading, and the graph with the state of each
 * epic and feature. Problems are passed on, not thrown, so a reader can still
 * show the rest.
 */
export function exportDocs(root) {
  const { entries, problems } = collect(root);
  return {
    entries: entries.map((entry) => ({
      ...entry,
      anchor: entry.heading ? headingAnchor(entry.heading) : "",
    })),
    graph: graphData(buildGraph(entries)),
    problems,
  };
}
