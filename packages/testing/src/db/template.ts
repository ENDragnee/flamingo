import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { databaseName, namespacedPrefix, templateName, urlFor } from "./names";

export interface TestDatabaseConfig {
  /**
   * A Postgres URL whose role may create and drop databases. Only the server
   * and credentials are used; the harness makes its own databases there.
   * Point it at a throwaway server, such as the `postgres-test` service.
   */
  adminUrl: string;
  /**
   * Prefix for this package's databases (`<prefix>_template`, `<prefix>_w1`,
   * …). Give each package its own, so packages testing in parallel never
   * share a database.
   */
  prefix: string;
  /**
   * Added to every database name (`<prefix>_<namespace>_template`, …), so
   * two checkouts can test the same package on one server at once.
   * Defaults to `TEST_DATABASE_NAMESPACE`; unset or empty keeps the plain
   * names.
   */
  namespace?: string;
  /**
   * A Prisma migrations folder: one sub-folder per migration, each holding a
   * `migration.sql`, applied in name order.
   */
  migrationsDir: string;
}

/** What the global setup hands to each worker through Vitest's `provide`. */
export interface ProvidedTestDatabase {
  adminUrl: string;
  /** The configured prefix with the namespace already added. */
  prefix: string;
  template: string;
}

function migrationFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((entry) => statSync(path.join(dir, entry)).isDirectory())
    .sort()
    .map((entry) => path.join(dir, entry, "migration.sql"));
}

function fingerprint(files: string[]): string {
  const hash = createHash("sha256");
  for (const file of files) hash.update(file).update("\0").update(readFileSync(file)).update("\0");
  return `waldo-test-template:${hash.digest("hex")}`;
}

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

/**
 * Makes sure `<prefix>_template` holds every migration in `migrationsDir`.
 * The template is rebuilt only when the migration files change: their hash
 * is stored as the database's comment. Workers then clone it with
 * `CREATE DATABASE … TEMPLATE`, which copies files instead of replaying SQL.
 *
 * Migrations are applied as plain SQL, without the Prisma CLI, so tests need
 * no Prisma engine. Each file runs as one multi-statement query.
 */
export async function ensureTemplate(config: TestDatabaseConfig): Promise<ProvidedTestDatabase> {
  const prefix = namespacedPrefix(
    config.prefix,
    config.namespace ?? process.env.TEST_DATABASE_NAMESPACE,
  );
  const template = templateName(prefix);
  const files = migrationFiles(config.migrationsDir);
  const expected = fingerprint(files);

  const admin = await connect(config.adminUrl);
  try {
    // Two runs of the same package (watch mode and a one-off run) must not
    // rebuild the template at the same time.
    await admin.query("SELECT pg_advisory_lock(hashtext($1))", [template]);
    const { rows } = await admin.query<{ comment: string | null }>(
      "SELECT shobj_description(oid, 'pg_database') AS comment FROM pg_database WHERE datname = $1",
      [template],
    );
    if (rows[0]?.comment !== expected) {
      await admin.query(`DROP DATABASE IF EXISTS ${template} WITH (FORCE)`);
      await admin.query(`CREATE DATABASE ${template}`);
      const db = await connect(urlFor(config.adminUrl, template));
      try {
        for (const file of files) {
          try {
            await db.query(readFileSync(file, "utf8"));
          } catch (error) {
            throw new Error(`Migration ${path.relative(config.migrationsDir, file)} failed`, {
              cause: error,
            });
          }
        }
      } finally {
        await db.end();
      }
      // Stored last: a template whose migrations failed part-way is rebuilt.
      await admin.query(`COMMENT ON DATABASE ${template} IS '${expected}'`);
    }
  } finally {
    await admin.end();
  }
  return { adminUrl: config.adminUrl, prefix, template };
}

/**
 * Replaces `name` with a fresh copy of the template. `WITH (FORCE)` ends
 * connections a previous test file in this worker left open.
 */
export async function cloneTemplate(provided: ProvidedTestDatabase, name: string): Promise<string> {
  const database = databaseName(name);
  const admin = await connect(provided.adminUrl);
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${database} TEMPLATE ${databaseName(provided.template)}`);
  } finally {
    await admin.end();
  }
  return urlFor(provided.adminUrl, database);
}
