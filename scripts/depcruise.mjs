#!/usr/bin/env node
/**
 * dependency-cruiser, one run per tsconfig (adapted from maya-flix).
 *
 * apps/web maps `@/` to its own src/, so it runs with its own tsconfig. The
 * packages run together, from their sources.
 *
 *   pnpm lint:depcruise             every target
 *   pnpm lint:depcruise web         one target by name
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const TARGETS = [
  { name: "web", dir: "apps/web", src: "apps/web/src" },
  { name: "packages", dir: null, src: "packages", glob: true },
];

/**
 * The resolver depcruise uses reads `paths` against `baseUrl` and does not
 * follow `extends`. TypeScript 6 resolves `paths` without `baseUrl`, so a
 * wrapper repeats the app's `paths` with an explicit `baseUrl`, for
 * depcruise only.
 */
function tsconfigFor(t) {
  const dir = path.join(root, "node_modules/.cache/depcruise");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${t.name}.tsconfig.json`);
  const appDir = path.join(root, t.dir);
  const appConfig = path.join(appDir, "tsconfig.json");
  const { options } = ts.parseJsonConfigFileContent(
    ts.readConfigFile(appConfig, ts.sys.readFile).config,
    ts.sys,
    appDir,
    undefined,
    appConfig,
  );
  const baseUrl = options.baseUrl ?? options.pathsBasePath ?? appDir;
  writeFileSync(
    file,
    JSON.stringify(
      {
        extends: appConfig,
        compilerOptions: { baseUrl, paths: options.paths ?? {}, ignoreDeprecations: "6.0" },
        include: [path.join(root, t.src, "**/*")],
      },
      null,
      2,
    ),
  );
  return file;
}

const only = process.argv.slice(2);
let failed = false;
for (const t of TARGETS) {
  if (only.length && !only.includes(t.name)) continue;
  if (!existsSync(path.join(root, t.src))) continue;
  const args = ["--config", ".dependency-cruiser.cjs"];
  if (t.dir) args.push("--ts-config", tsconfigFor(t));
  if (t.glob) {
    const sources = readdirSync(path.join(root, t.src))
      .map((p) => `${t.src}/${p}/src`)
      .filter((p) => existsSync(path.join(root, p)));
    if (!sources.length) continue;
    args.push(...sources);
  } else args.push(t.src);
  console.log(`\n── depcruise ${t.name} (${t.src})`);
  const r = spawnSync("depcruise", args, { cwd: root, stdio: "inherit", shell: false });
  if (r.error) throw r.error;
  if (r.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
