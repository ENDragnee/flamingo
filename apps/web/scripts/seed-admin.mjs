// `pnpm seed:admin`: creates the first admin account from ADMIN_SEED_EMAIL and
// ADMIN_SEED_PASSWORD (EPIC-01 Migration Plan). Safe to run again: once an
// admin exists it changes nothing. It checks only the settings it uses, so it
// runs before the rest of `.env` is filled in, and the running app never
// needs the password.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "@waldo/auth/server";
import { STAFF_PASSWORD_MIN_LENGTH } from "@waldo/contracts";
import { createDb, seedFirstAdmin } from "@waldo/db";
import { findRepoRoot, loadHierarchicalEnv } from "@waldo/env";
import { createServerEnv, envProblemsFrom, InvalidEnvError } from "@waldo/env/server";
import { newId } from "@waldo/shared";
import { z } from "zod";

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
    server: {
      DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
      ADMIN_SEED_EMAIL: z.email(),
      ADMIN_SEED_PASSWORD: z.string().min(STAFF_PASSWORD_MIN_LENGTH).max(128),
      ADMIN_SEED_NAME: z.string().trim().min(1).default("Admin"),
    },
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
    const result = await seedFirstAdmin(db, {
      name: env.ADMIN_SEED_NAME,
      email: env.ADMIN_SEED_EMAIL,
      password: env.ADMIN_SEED_PASSWORD,
      hashPassword,
      generateId: newId,
    });
    console.log(
      result.status === "created"
        ? `Created the first admin, ${env.ADMIN_SEED_EMAIL}. The password must be changed at first sign-in.`
        : "An admin already exists; nothing was changed.",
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
