#!/usr/bin/env node
/**
 * Writes packages/api/openapi.json from the built app (run `build` first;
 * turbo does). With --check, fails when the committed file is stale.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { openApiDocument } from "../dist/index.mjs";

const file = fileURLToPath(new URL("../openapi.json", import.meta.url));
/** This app's API, as named in its OpenAPI document. */
const info = {
  title: "Flamingo API",
  version: "1.0.0",
  description: "Staff API for Flamingo. Every response is `{ data }` or `{ error }`.",
};

const fresh = `${JSON.stringify(openApiDocument(info), null, 2)}\n`;

if (process.argv.includes("--check")) {
  let committed = "";
  try {
    committed = readFileSync(file, "utf8");
  } catch {}
  if (committed !== fresh) {
    console.error("packages/api/openapi.json is stale. Run `pnpm api:contract` and commit it.");
    process.exit(1);
  }
  console.log("packages/api/openapi.json is up to date.");
} else {
  writeFileSync(file, fresh);
  console.log("Wrote packages/api/openapi.json");
}
