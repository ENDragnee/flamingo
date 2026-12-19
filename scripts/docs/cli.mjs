#!/usr/bin/env node
// pnpm docs <ID or words>     find a document by ID, or by words in its title
// pnpm docs:new dec|arch "…"  create the next decision or architecture document
// pnpm docs:index             rewrite docs/INDEX.md
// pnpm docs:check             check IDs, links, the package list and the index

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { check, collect, find, nextId, renderIndex, slugify } from "./lib.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const [command, ...args] = process.argv.slice(2);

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
      "  pnpm docs:check               check IDs, links, the package list and the index",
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
    console.log(`docs/INDEX.md: ${entries.length} entries`);
    break;
  }
  case "check": {
    const { entries } = collect(root);
    const { problems } = check(root, { index: renderIndex(entries) });
    if (problems.length) {
      for (const problem of problems) console.error(problem);
      console.error(`\n${problems.length} documentation problem(s).`);
      process.exit(1);
    }
    console.log(`Documentation OK: ${entries.length} entries.`);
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
