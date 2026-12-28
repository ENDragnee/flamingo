import type { Tx } from "@waldo/db";

/**
 * The read-only snapshot every report answer runs in (EPIC-07/D1). The
 * transaction itself is opened REPEATABLE READ by `readReport`; these are
 * the statements that make it read-only and bound it.
 */

/**
 * Makes the transaction read-only, gives each of its statements at most
 * `timeoutMs`, and turns JIT compilation off. Run it first, before any query: the snapshot is taken at the
 * first query, so every part of the answer reads the same one.
 */
export async function startSnapshot(tx: Tx, timeoutMs: number): Promise<void> {
  await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
  // A number we format, not user input: SET takes no bind parameter.
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${Math.max(1, Math.floor(timeoutMs))}`);
  // A report's queries are costed high enough to be JIT-compiled, which
  // costs about 0.7 s each over a year and saves less than it costs at this
  // scale (EPIC-07/D15; measured by `reporting-year.test.ts`).
  await tx.$executeRawUnsafe("SET LOCAL jit = off");
}

/** Whether `error` is a statement cut off by `statement_timeout` (SQLSTATE 57014). */
export function isStatementTimeout(error: unknown): boolean {
  const seen = new Set<unknown>();
  const visit = (value: unknown, depth: number): boolean => {
    if (value === null || typeof value !== "object" || seen.has(value) || depth > 5) return false;
    seen.add(value);
    const record = value as Record<string, unknown>;
    for (const key of ["code", "originalCode", "sqlState"]) {
      if (record[key] === "57014") return true;
    }
    const message = typeof record.message === "string" ? record.message : "";
    if (/canceling statement due to statement timeout|57014/.test(message)) return true;
    return ["cause", "meta", "kind", "error"].some((key) => visit(record[key], depth + 1));
  };
  return visit(error, 0);
}
