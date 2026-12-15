import { err, ok, type Result } from "@waldo/shared";

/**
 * Returned when a conditional write changed no row: another request got there
 * first (design D7). The code matches the API's `record_changed` error.
 */
export interface RecordChanged {
  code: "record_changed";
  message: string;
}

export const RECORD_CHANGED: RecordChanged = {
  code: "record_changed",
  message: "This record was already handled",
};

/**
 * The part of a Prisma model delegate (`tx.round`, `tx.user`, …) this helper
 * uses. Prisma's own delegate types satisfy it.
 */
export interface UpdateManyAndReturn<TArgs, TRow> {
  updateManyAndReturn(args: TArgs): PromiseLike<TRow[]>;
}

/**
 * Updates the one row matching `where`, but only while it still matches.
 * Put the expected state in `where` (`{ id, status: "pending" }`), and the
 * write is one `UPDATE … WHERE` statement: when two requests race, the
 * database lets exactly one of them change the row. The loser gets
 * `RECORD_CHANGED` instead of overwriting the winner.
 *
 * Use it inside `withTx` when the change is part of a larger write. `where`
 * must identify at most one row (include the id); a match on several rows is
 * a programming error and throws.
 *
 * @example
 * const result = await conditionalUpdate(tx.round, {
 *   where: { id, status: "pending" },
 *   data: { status: "approved", decidedById: actor.id },
 * });
 * if (!result.ok) return result; // "This record was already handled"
 */
export async function conditionalUpdate<TArgs, TRow>(
  model: UpdateManyAndReturn<TArgs, TRow>,
  // NoInfer: TArgs comes from the model's own argument type, so Prisma checks
  // `where` and `data` against that model's columns.
  args: NoInfer<TArgs>,
): Promise<Result<TRow, RecordChanged>> {
  const rows = await model.updateManyAndReturn(args);
  if (rows.length > 1) {
    throw new Error(`conditionalUpdate matched ${rows.length} rows; its where must name one row`);
  }
  const [row] = rows;
  return row === undefined ? err(RECORD_CHANGED) : ok(row);
}

/**
 * Edits a whole record that carries a `version` column (staff details, menu
 * items). The write succeeds only if the row still has the `version` the
 * editor loaded, and it bumps the version, so of two people saving the same
 * form, the second gets `RECORD_CHANGED`.
 *
 * @example
 * await versionedUpdate(tx.user, { id, version, data: { name, role } });
 */
export function versionedUpdate<TArgs extends { data: unknown }, TRow extends { version: number }>(
  model: UpdateManyAndReturn<TArgs, TRow>,
  {
    id,
    version,
    data,
  }: { id: string; version: number; data: Omit<NoInfer<TArgs>["data"], "version"> },
): Promise<Result<TRow, RecordChanged>> {
  // The cast is safe: every Prisma model with `id` and `version` accepts this
  // shape, and `data` was checked against the model's update input above.
  const args = {
    where: { id, version },
    data: { ...data, version: { increment: 1 } },
  } as unknown as TArgs;
  return conditionalUpdate(model, args);
}
