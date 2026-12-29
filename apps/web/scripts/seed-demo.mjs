// `pnpm db:seed`: loads the demo menu, sections and tables (FEATURE-0209,
// scripts/demo-data.ts), then the demo staff, on a fresh database 28 closed
// days of history (FEATURE-0710, scripts/demo-history.ts), an open business
// day and its bills and tickets (FEATURE-0309, scripts/demo-service.ts), then the
// `simulated` payment provider and the demo day's paid, split and discounted
// bills (FEATURE-0412, scripts/demo-payments.ts), then the lounge's
// reservations (FEATURE-0507, scripts/demo-lounge.ts), then the demo inn
// (FEATURE-0613, scripts/demo-inn.ts), then the site facts and the booking
// requests (FEATURE-0812, scripts/demo-requests.ts), and last the stock items,
// opening counts and recipes (FEATURE-0911, scripts/demo-stock.ts). Safe to
// run again: it
// adds only what is missing. It checks only DATABASE_URL, the one
// setting it uses. The demo accounts share one known password, so it refuses
// to run when NODE_ENV is production.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "@waldo/auth/server";
import { createDb } from "@waldo/db";
import { findRepoRoot, loadHierarchicalEnv } from "@waldo/env";
import { createServerEnv, envProblemsFrom, InvalidEnvError } from "@waldo/env/server";
import { newId } from "@waldo/shared";
import { z } from "zod";
// Node strips the types (Node 22.18 or later).
import { seedDemoData } from "./demo-data.ts";
import { demoHistory } from "./demo-history.ts";
import { seedDemoInn } from "./demo-inn.ts";
import { seedDemoLounge } from "./demo-lounge.ts";
import { seedDemoPayments } from "./demo-payments.ts";
import { seedDemoRequests } from "./demo-requests.ts";
import { DEMO_PASSWORD, seedDemoService } from "./demo-service.ts";
import { seedDemoStock } from "./demo-stock.ts";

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
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "pnpm db:seed adds demo accounts with a known password; it does not run in production.",
    );
  }
  const env = readSettings();
  const db = createDb({ url: env.DATABASE_URL, poolMax: 1 });
  try {
    // The steps share kinds (bills, rounds, tickets, notifications): add them up.
    const added = {};
    for (const step of [
      await seedDemoData(db),
      await seedDemoService(db, {
        hashPassword,
        generateId: newId,
        beforeDay: demoHistory({ generateId: newId }),
      }),
      await seedDemoPayments(db, { generateId: newId }),
      await seedDemoLounge(db),
      await seedDemoInn(db),
      await seedDemoRequests(db),
      await seedDemoStock(db),
    ]) {
      for (const [kind, count] of Object.entries(step)) added[kind] = (added[kind] ?? 0) + count;
    }
    const counts = Object.entries(added).map(([kind, count]) => `${count} ${kind}`);
    console.log(
      Object.values(added).some((count) => count > 0)
        ? `Added ${counts.join(", ")}. Demo staff sign in with the password "${DEMO_PASSWORD}".`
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
