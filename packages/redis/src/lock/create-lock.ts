import type { Guard } from "../client/guard";
import type { Key, KeyBuilder } from "../keys/keys";
import { EXTEND_SCRIPT, RELEASE_SCRIPT } from "./scripts";
import type { Lock, LockManager, LockOptions } from "./types";

export interface LockManagerDeps {
  guard: Guard;
  keys: KeyBuilder;
  randomToken: () => string;
}

export function createLockManager(deps: LockManagerDeps): LockManager {
  const { guard, keys, randomToken } = deps;

  return {
    async acquire(key: Key, options: LockOptions): Promise<Lock | null> {
      const token = randomToken();
      const namespace = keys.namespaceOf(key);

      const acquired = await guard.execute<boolean>({
        operation: "acquire",
        namespace,
        run: (client) => client.setWithTtl(key, token, options.ttlMs, true),
        // No lease rather than an optimistic one — see LockManager.acquire.
        fallback: () => false,
        outcome: (ok) => (ok ? "ok" : "miss"),
      });

      if (!acquired) return null;

      return {
        token,

        extend(ttlMs) {
          return guard.execute<boolean>({
            operation: "acquire",
            namespace,
            run: async (client) => (await client.eval(EXTEND_SCRIPT, [key], [token, ttlMs])) === 1,
            fallback: () => false,
          });
        },

        async release() {
          await guard.execute<boolean>({
            operation: "release",
            namespace,
            run: async (client) => (await client.eval(RELEASE_SCRIPT, [key], [token])) === 1,
            // A lease that cannot be released expires on its own; that is what
            // the TTL is for.
            fallback: () => false,
          });
        },
      };
    },
  };
}
