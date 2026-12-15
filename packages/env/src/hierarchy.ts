import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse } from "dotenv";
import { expand } from "dotenv-expand";

/**
 * Walks up from `startDir` looking for `pnpm-workspace.yaml` — the one file
 * guaranteed to exist at the monorepo root and nowhere else. Locating root
 * this way (rather than a hardcoded relative `../..`) is what lets every
 * app/package resolve the same root regardless of how deeply it's nested.
 */
export function findRepoRoot(startDir: string): string {
  let dir = startDir;
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(
        `Could not locate pnpm-workspace.yaml above ${startDir} — is this inside the monorepo?`,
      );
    }
    dir = parent;
  }
}

export type EnvRecord = Record<string, string>;

export interface LoadHierarchicalEnvOptions {
  /**
   * Env-file directories ordered from LEAST to MOST specific — e.g.
   * `[repoRoot, appDir]`, or `[repoRoot, packageDir, appDir]` to add a
   * package-level layer. The last directory's values win.
   */
  dirs: string[];
  /** "development" | "test" | "production" | ... */
  mode: string;
}

/**
 * The 4 files read per directory, weakest to strongest: a mode-specific file
 * beats the base file, and a `.local` (gitignored, personal) variant of either
 * beats its non-local counterpart. This is the precedence Next.js and Vite use
 * inside one directory.
 */
function fileSuffixesForMode(mode: string): string[] {
  return [".env", ".env.local", `.env.${mode}`, `.env.${mode}.local`];
}

/**
 * Resolves the final env for one build by layering `.env*` files across
 * directories (root → package → app, later wins) and, within each
 * directory, across the base/local/mode file precedence (later
 * wins). Real process.env — values actually set by the shell, Docker, CI,
 * or Turborepo — always takes final precedence over every file, at any
 * layer: a deployment that injects config via real environment variables
 * (no .env file in the image) must never be silently overridden by a
 * checked-in default.
 *
 * Full precedence, lowest to highest:
 *   root/.env  <  root/.env.local  <  root/.env.[mode]  <  root/.env.[mode].local
 *     <  ...(repeat per additional layer, e.g. a package dir)...
 *     <  app/.env  <  app/.env.local  <  app/.env.[mode]  <  app/.env.[mode].local
 *     <  real process.env
 */
export function loadHierarchicalEnv({ dirs, mode }: LoadHierarchicalEnvOptions): EnvRecord {
  let merged: EnvRecord = {};

  for (const dir of dirs) {
    for (const suffix of fileSuffixesForMode(mode)) {
      const filePath = join(dir, suffix);
      if (!existsSync(filePath)) continue;
      const parsed = parse(readFileSync(filePath));
      merged = { ...merged, ...parsed };
    }
  }

  // Resolve `${VAR}`-style interpolation against the fully merged layers,
  // not per-file — so a package layer can reference a value defined at the
  // root layer. `processEnv: {}` (rather than the default, real
  // `process.env`) keeps this a pure in-memory expansion; real process.env
  // is layered in explicitly, with correct priority, in the next step.
  const expanded = expand({ parsed: { ...merged }, processEnv: {} });
  merged = expanded.parsed ?? merged;

  for (const key of Object.keys(merged)) {
    const real = process.env[key];
    if (real !== undefined) merged[key] = real;
  }

  return merged;
}
