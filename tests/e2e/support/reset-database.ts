// Replaces the end-to-end database with a fresh one: every migration, then
// the accounts in `accounts.ts`, the audit entries in `history.ts` and the
// home page's room type in `site-room.ts`.
// `playwright.config.ts` runs it before it starts the app, which it points at
// this database. It uses only the server TEST_DATABASE_URL names (the
// `postgres-test` service), never DATABASE_URL.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "@waldo/auth/server";
import { createDb } from "@waldo/db";
import { newId } from "@waldo/shared";
import { Client } from "pg";
import { ACCOUNTS, E2E_DATABASE, e2eDatabaseUrl } from "./accounts.ts";
import { HISTORY, historyTimes } from "./history.ts";
import { SITE_ROOM } from "./site-room.ts";

const migrationsDir = fileURLToPath(
  new URL("../../../packages/db/prisma/migrations", import.meta.url),
);

async function connect(url: string): Promise<Client> {
  const client = new Client({ connectionString: url });
  try {
    await client.connect();
  } catch (error) {
    throw new Error(
      `Cannot reach the test database server at ${new URL(url).host}. ` +
        "Start it with `docker compose up -d postgres-test`, or set TEST_DATABASE_URL.",
      { cause: error },
    );
  }
  return client;
}

async function recreate(serverUrl: string): Promise<string> {
  const admin = await connect(serverUrl);
  try {
    // FORCE ends connections a server from an earlier run left open.
    await admin.query(`DROP DATABASE IF EXISTS ${E2E_DATABASE} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${E2E_DATABASE}`);
  } finally {
    await admin.end();
  }

  const url = e2eDatabaseUrl(serverUrl);
  const db = await connect(url);
  try {
    const migrations = readdirSync(migrationsDir)
      .filter((entry) => statSync(path.join(migrationsDir, entry)).isDirectory())
      .sort();
    for (const migration of migrations) {
      await db.query(readFileSync(path.join(migrationsDir, migration, "migration.sql"), "utf8"));
    }
  } finally {
    await db.end();
  }
  return url;
}

async function seed(url: string): Promise<void> {
  const db = createDb({ url, poolMax: 1 });
  const ids = new Map<string, string>();
  try {
    for (const account of ACCOUNTS) {
      const id = newId();
      ids.set(account.email, id);
      await db.user.create({
        data: {
          id,
          name: account.name,
          email: account.email,
          role: account.role,
          mustChangePassword: account.mustChangePassword,
          accounts: {
            create: {
              id: newId(),
              accountId: id,
              providerId: "credential",
              password: await hashPassword(account.password),
            },
          },
        },
      });
    }
    await db.auditEntry.createMany({
      data: historyTimes().flatMap((at) =>
        HISTORY.map(({ account, ...entry }) => ({
          ...entry,
          at,
          entityId: newId(),
          actorId: ids.get(account.email)!,
          actorLabel: account.name,
        })),
      ),
    });
    const { type, number, floor, maxGuests, nightlyRate } = SITE_ROOM;
    await db.roomType.create({
      data: { name: type, maxGuests, nightlyRate, rooms: { create: { number, floor } } },
    });
  } finally {
    await db.$disconnect();
  }
}

const serverUrl = process.env.TEST_DATABASE_URL;
if (!serverUrl) {
  console.error("Set TEST_DATABASE_URL (see .env.example) to the postgres-test server.");
  process.exit(1);
}
await seed(await recreate(serverUrl));
