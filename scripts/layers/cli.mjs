#!/usr/bin/env node
/** `pnpm lint:layers`: the checks in lint.mjs, over this repository. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { check } from "./lint.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const problems = check(root);
if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  console.error(`\n${problems.length} layering problem(s) (DEC-0044, EPIC-11/D6).`);
  process.exit(1);
}
console.log("Module layers hold.");
