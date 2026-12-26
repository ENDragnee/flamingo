import { findRepoRoot, loadHierarchicalEnv } from "@waldo/env";
import type { NextConfig } from "next";
import { parseServerEnv } from "./src/env-schema";

// Next reads `.env*` files from apps/web only. Layer the repository root's
// files under them (apps/web files and real environment variables win), so
// one root `.env` serves the app, Prisma and Docker Compose.
const appDir = process.cwd();
const repoRoot = findRepoRoot(appDir);
const fileEnv = loadHierarchicalEnv({
  dirs: [repoRoot, appDir],
  mode: process.env.NODE_ENV ?? "development",
});
for (const [key, value] of Object.entries(fileEnv)) process.env[key] ??= value;

// Check the server settings now: a missing or malformed one stops `next dev`,
// `next build` and `next start` before anything else runs (EPIC-01/D8). The
// standalone server skips this file; `src/instrumentation.ts` checks there.
parseServerEnv(process.env);

const nextConfig: NextConfig = {
  // A self-contained server in `.next/standalone` for VPS and shared hosting
  // (docs/deploy.md). Tracing starts at the repository root, so the
  // workspace packages it imports are copied in too.
  output: "standalone",
  outputFileTracingRoot: repoRoot,
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
