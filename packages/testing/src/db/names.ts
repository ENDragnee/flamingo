const IDENTIFIER = /^[a-z_][a-z0-9_]{0,40}$/;

/** Checks a database name before it is spliced into `CREATE DATABASE`, which takes no parameters. */
export function databaseName(name: string): string {
  if (!IDENTIFIER.test(name)) {
    throw new Error(`Invalid test database name "${name}": use lowercase letters, digits and _.`);
  }
  return name;
}

const NAMESPACE = /^[a-z0-9_]{1,20}$/;

/**
 * The prefix with the run's namespace added (`TEST_DATABASE_NAMESPACE`), so
 * two checkouts testing the same package on one server use different
 * databases: `<prefix>_<namespace>_template`, `<prefix>_<namespace>_w1`.
 * Without a namespace the prefix is unchanged.
 */
export function namespacedPrefix(prefix: string, namespace?: string): string {
  if (namespace === undefined || namespace === "") return prefix;
  if (!NAMESPACE.test(namespace)) {
    throw new Error(
      `Invalid TEST_DATABASE_NAMESPACE "${namespace}": use up to 20 lowercase letters, digits and _.`,
    );
  }
  return `${prefix}_${namespace}`;
}

export const templateName = (prefix: string) => databaseName(`${prefix}_template`);

/**
 * One database per Vitest worker. `VITEST_POOL_ID` is the worker's slot
 * (1..maxWorkers), stable for the worker's life and unique among the workers
 * running at once.
 */
export const workerName = (
  prefix: string,
  poolId: string | undefined = process.env.VITEST_POOL_ID,
) => databaseName(`${prefix}_w${poolId ?? "1"}`);

/** The admin URL with its database swapped for `database`. */
export function urlFor(adminUrl: string, database: string): string {
  const url = new URL(adminUrl);
  url.pathname = `/${database}`;
  return url.toString();
}
