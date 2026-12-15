const IDENTIFIER = /^[a-z_][a-z0-9_]{0,40}$/;

/** Checks a database name before it is spliced into `CREATE DATABASE`, which takes no parameters. */
export function databaseName(name: string): string {
  if (!IDENTIFIER.test(name)) {
    throw new Error(`Invalid test database name "${name}": use lowercase letters, digits and _.`);
  }
  return name;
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
