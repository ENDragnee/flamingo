#!/usr/bin/env node
// Regenerates src/generated/ to a scratch directory and diffs every file
// against the committed one, failing (non-zero exit) on drift. Run in CI
// so a stale generated client (someone forgot `pnpm api:contract` after
// packages/api/openapi.json changed) fails with a clear message rather than
// shipping outdated types and SDK functions. Copied from maya-flix.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const committedDir = join(packageRoot, "src/generated");
const scratchDir = mkdtempSync(join(tmpdir(), "flamingo-api-client-check-"));
const scratchOutput = join(scratchDir, "generated");

async function listFilesRecursive(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const fullPath = join(dir, entry.name);
      return entry.isDirectory() ? listFilesRecursive(fullPath) : [fullPath];
    }),
  );
  return files.flat();
}

try {
  execFileSync(
    "pnpm",
    [
      "exec",
      "openapi-ts",
      "-f",
      "openapi-ts.config.ts",
      "-i",
      "../api/openapi.json",
      "-o",
      scratchOutput,
    ],
    { cwd: packageRoot, stdio: "inherit" },
  );

  const [committedFiles, freshFiles] = await Promise.all([
    listFilesRecursive(committedDir),
    listFilesRecursive(scratchOutput),
  ]);
  const committedRel = new Set(committedFiles.map((f) => relative(committedDir, f)));
  const freshRel = new Set(freshFiles.map((f) => relative(scratchOutput, f)));

  const missing = [...freshRel].filter((f) => !committedRel.has(f));
  const extra = [...committedRel].filter((f) => !freshRel.has(f));
  const changed = [...freshRel].filter(
    (f) =>
      committedRel.has(f) &&
      readFileSync(join(committedDir, f), "utf8") !== readFileSync(join(scratchOutput, f), "utf8"),
  );

  if (missing.length || extra.length || changed.length) {
    console.error(
      "\npackages/api-client/src/generated/ is stale relative to packages/api/openapi.json.",
    );
    if (missing.length) console.error(`  missing (regen would add): ${missing.join(", ")}`);
    if (extra.length) console.error(`  extra (regen would remove): ${extra.join(", ")}`);
    if (changed.length) console.error(`  changed: ${changed.join(", ")}`);
    console.error("Run `pnpm api:contract` and commit the result.\n");
    process.exit(1);
  }

  console.log("packages/api-client/src/generated/ is up to date.");
} finally {
  rmSync(scratchDir, { recursive: true, force: true });
}
