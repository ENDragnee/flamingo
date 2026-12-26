// `pnpm db:seed`: loads the demo menu, sections and tables (FEATURE-0209,
// scripts/demo-data.ts). Safe to run again: it adds only what is missing.
// It checks only DATABASE_URL, the one setting it uses.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDb } from "@waldo/db";
import { findRepoRoot, loadHierarchicalEnv } from "@waldo/env";
import { createServerEnv, envProblemsFrom, InvalidEnvError } from "@waldo/env/server";
import { z } from "zod";
// Node strips the types (Node 22.18 or later).
import { seedDemoData } from "./demo-data.ts";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readSettings() {
  // The same files the app reads (next.config.ts); real environment variables win.
  const runtimeEnv = {
    ...loadHierarchicalEnv({
      dirs: [findRepoRoot(appDir), appDir],
      mode: process.env.NODE_ENV ?? "development",
    }),
    ...process.env,
  };
  return createServerEnv({
    runtimeEnv,
    server: { DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }) },
    onValidationError: (issues) => {
      throw new InvalidEnvError(
        envProblemsFrom(issues, runtimeEnv),
        "Set these in .env at the repository root, or in the environment.",
      );
    },
  });
}

async function main() {
  const env = readSettings();
  const db = createDb({ url: env.DATABASE_URL, poolMax: 1 });
  try {
    const added = await seedDemoData(db);
    const counts = Object.entries(added).map(([kind, count]) => `${count} ${kind}`);
    console.log(
      Object.values(added).some((count) => count > 0)
        ? `Added ${counts.join(", ")}.`
        : "The demo data is already there; nothing was changed.",
    );
  } finally {
    await db.$disconnect();
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
