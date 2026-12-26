#!/usr/bin/env node
// pnpm docs <ID or words>     find a document by ID, or by words in its title
// pnpm docs:new dec|arch "…"  create the next decision or architecture document
// pnpm docs:index             rewrite docs/INDEX.md
// pnpm docs:check             check IDs, links, dependencies, the package list and the index
// pnpm docs:graph [ID]        print the dependency chain of everything, or of one ID
// pnpm docs:next [FEATURE]    list ready and blocked features, or print one feature's brief
// pnpm docs:board             write .board/index.html, the feature board
// node scripts/docs/cli.mjs json [--root DIR]  print every entry and the graph as JSON

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { renderBoard } from "./board.mjs";
import {
  TRACK_VIEWS,
  buildGraph,
  graphData,
  renderBrief,
  renderFeaturesPage,
  renderGraph,
  renderNext,
} from "./graph.mjs";
import { check, collect, exportDocs, find, nextId, renderIndex, slugify } from "./lib.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const [command, ...rawArgs] = process.argv.slice(2);

/**
 * `--track backend|frontend` (or `-t`, or `--track=…`) picks one person's view;
 * DOCS_TRACK sets a default, and `--track all` clears it.
 */
function takeTrack(list) {
  let track = process.env.DOCS_TRACK || undefined;
  const rest = [];
  for (let i = 0; i < list.length; i++) {
    const arg = list[i];
    if (arg === "--track" || arg === "-t") track = list[++i];
    else if (arg.startsWith("--track=")) track = arg.slice(8);
    else rest.push(arg);
  }
  if (track === "all") track = undefined;
  if (track !== undefined && !TRACK_VIEWS.includes(track)) {
    console.error(`--track must be ${TRACK_VIEWS.join(", ")} or all, not "${track}"`);
    process.exit(1);
  }
  return { track, args: rest };
}
const { track, args } = takeTrack(rawArgs);

const NEW_KINDS = {
  dec: { kind: "DEC", dir: "docs/decisions", template: "docs/templates/DECISION.md" },
  arch: { kind: "ARCH", dir: "docs/architecture", template: "docs/templates/ARCHITECTURE.md" },
};

function today() {
  return new Date().toISOString().slice(0, 10);
}

function usage(code = 1) {
  console.error(
    [
      "Usage:",
      "  pnpm docs <ID or words>       find a document (DEC-0002, EPIC-01, FEATURE-0103, EPIC-03/D4, Q-01, or title words)",
      '  pnpm docs:new dec "Title"     create docs/decisions/DEC-NNNN-<slug>.md',
      '  pnpm docs:new arch "Title"    create docs/architecture/ARCH-NNN-<slug>.md',
      "  pnpm docs:index               rewrite docs/INDEX.md",
      "  pnpm docs:check               check IDs, links, dependencies, the package list and the index",
      "  pnpm docs:graph [ID]          the dependency chain of every epic and feature, or of one ID",
      "  pnpm docs:next [FEATURE-NNMM] features in progress, ready and blocked, or one feature's brief",
      "                                --track backend|frontend for one person's view (default: $DOCS_TRACK)",
      "  pnpm docs:board               write .board/index.html, the feature board",
      "  node scripts/docs/cli.mjs json [--root DIR]",
      "                                every entry and the graph as JSON, for scripts/board",
    ].join("\n"),
  );
  process.exit(code);
}

switch (command) {
  case "find": {
    const query = args.join(" ");
    if (!query) usage();
    const { entries } = collect(root);
    const found = find(entries, query);
    if (!found.length) {
      console.error(`Nothing matches "${query}". The full list is docs/INDEX.md.`);
      process.exit(1);
    }
    for (const entry of found) {
      const status = entry.status ? ` [${entry.status}]` : "";
      console.log(`${entry.id}  ${entry.title}${status}\n  ${entry.file}:${entry.line}`);
    }
    break;
  }
  case "new": {
    const spec = NEW_KINDS[args[0]];
    const title = args.slice(1).join(" ").trim();
    if (!spec || !title) usage();
    const { entries } = collect(root);
    const id = nextId(spec.kind, entries);
    const path = join(root, spec.dir, `${id}-${slugify(title)}.md`);
    if (existsSync(path)) throw new Error(`${relative(root, path)} already exists`);
    const template = readFileSync(join(root, spec.template), "utf8");
    const body = template
      .slice(template.indexOf("---\n"))
      .replaceAll(`${spec.kind}-${spec.kind === "DEC" ? "NNNN" : "NNN"}`, id)
      .replace("title: …", `title: ${title}`)
      .replace("# … · …", `# ${id} · ${title}`)
      .replaceAll("YYYY-MM-DD", today());
    writeFileSync(path, body);
    console.log(relative(root, path));
    console.log("Run pnpm docs:index once it is written.");
    break;
  }
  case "index": {
    const { entries } = collect(root);
    writeFileSync(join(root, "docs/INDEX.md"), renderIndex(entries));
    writeFileSync(join(root, "docs/FEATURES.md"), renderFeaturesPage(buildGraph(entries)));
    console.log(`docs/INDEX.md: ${entries.length} entries; docs/FEATURES.md rewritten`);
    break;
  }
  case "check": {
    const { entries } = collect(root);
    const { problems } = check(root, {
      index: renderIndex(entries),
      features: renderFeaturesPage(buildGraph(entries)),
    });
    if (problems.length) {
      for (const problem of problems) console.error(problem);
      console.error(`\n${problems.length} documentation problem(s).`);
      process.exit(1);
    }
    console.log(`Documentation OK: ${entries.length} entries.`);
    break;
  }
  case "graph": {
    const { entries } = collect(root);
    const id = args[0]?.toUpperCase();
    const text = renderGraph(buildGraph(entries), id);
    if (text === null) {
      console.error(`${args[0]} is not an epic or a feature. Try pnpm docs ${args[0]}.`);
      process.exit(1);
    }
    process.stdout.write(text);
    break;
  }
  case "next": {
    const { entries } = collect(root);
    const graph = buildGraph(entries);
    if (!args[0]) {
      process.stdout.write(renderNext(graph, { track }));
      break;
    }
    const id = args[0].toUpperCase();
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    const node = graph.get(id);
    const text = renderBrief(graph, id, {
      resolve: (cited) => byId.get(cited),
      epicDir: node ? dirname(graph.get(node.epic).file) : undefined,
      track,
    });
    if (text === null) {
      console.error(`${args[0]} is not a feature. pnpm docs:next lists them.`);
      process.exit(1);
    }
    process.stdout.write(text);
    if (node.state === "done") console.error(`\n${id} is already done.`);
    if (node.state !== "done" && (track ? node.tracks[track] : node).waiting.length)
      process.exit(2);
    break;
  }
  case "board": {
    const { entries } = collect(root);
    const out = join(root, ".board/index.html");
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(
      out,
      renderBoard(graphData(buildGraph(entries)), {
        generated: new Date().toISOString().slice(0, 16).replace("T", " "),
      }),
    );
    console.log(`Open ${out}`);
    break;
  }
  case "json": {
    // The live board (scripts/board) reads the documents as they are on main
    // through this, from a copy of them in DIR.
    const at = args.indexOf("--root");
    const dir = at >= 0 ? args[at + 1] : root;
    if (!dir) usage();
    process.stdout.write(JSON.stringify(exportDocs(dir)));
    break;
  }
  case "help":
  case "--help":
  case undefined:
    usage(command ? 0 : 1);
    break;
  default:
    usage();
}
