import { currentTx } from "@waldo/db";

/**
 * Runs `run` once the transaction this call is in commits, or now when it
 * is in none. A rollback runs nothing.
 */
export function afterCommit(run: () => Promise<void>): void {
  const scope = currentTx();
  if (scope) scope.afterCommit(run);
  else void run();
}
