import type { Guard } from "../client/guard";
import type { Key, KeyBuilder } from "../keys/keys";
import { ACQUIRE_SCRIPT, READ_SCRIPT, RELEASE_SCRIPT, RENEW_SCRIPT } from "./scripts";
import type { LeaseHolder, LeaseManager, LeaseResult, LeaseState } from "./types";

export interface LeaseManagerDeps {
  guard: Guard;
  keys: KeyBuilder;
  randomToken: () => string;
  now?: () => number;
}

/**
 * What is actually stored under the key.
 *
 * Short field names because this is written on every acquire and renew and
 * read on every page load of an edit form; the names are never seen outside
 * this file. `t` is the fencing token, `u` the holder's user id, `n` their
 * display name, `a` the epoch millisecond the claim was first taken.
 *
 * `a` survives a same-holder re-acquire (see `ACQUIRE_SCRIPT`) and a renew
 * leaves the value untouched, so it measures one editing session rather than
 * the time since the last reconnect. It may be absent: a lease written before
 * this field existed is still a perfectly good lease, and `decode` treats the
 * absence as unknown rather than as "just now".
 */
interface StoredLease {
  t: string;
  u: string;
  n?: string;
  a?: number;
}

export function createLeaseManager(deps: LeaseManagerDeps): LeaseManager {
  const { guard, keys, randomToken } = deps;
  const now = deps.now ?? (() => Date.now());

  return {
    async acquire(key: Key, input: { holder: LeaseHolder; ttlMs: number }): Promise<LeaseResult> {
      const token = randomToken();
      const stored: StoredLease = {
        t: token,
        u: input.holder.userId,
        ...(input.holder.displayName ? { n: input.holder.displayName } : {}),
        a: now(),
      };

      const result = await guard.execute<[number, string, number] | null>({
        operation: "acquire",
        namespace: keys.namespaceOf(key),
        run: async (client) =>
          (await client.eval(
            ACQUIRE_SCRIPT,
            [key],
            [JSON.stringify(stored), input.holder.userId, input.ttlMs],
          )) as [number, string, number],
        // Fails closed to "no lease", which given that the revision is what
        // protects the write degrades to "no editing banner" and never to
        // "unsafe write".
        fallback: () => null,
        outcome: (value) => (value?.[0] === 1 ? "ok" : "miss"),
      });

      if (!result) return { acquired: false, holder: null };

      const [acquired, value, ttlMs] = result;

      if (acquired === 1) {
        const at = now();
        return {
          acquired: true,
          token,
          expiresAt: at + ttlMs,
          // From the stored value the script returned, not from `stored`: on a
          // same-holder re-acquire the script kept the original, which is the
          // whole point of it.
          acquiredAt: decode(value, ttlMs, at)?.acquiredAt ?? at,
        };
      }

      return { acquired: false, holder: decode(value, ttlMs, now()) };
    },

    renew(key: Key, token: string, ttlMs: number): Promise<boolean> {
      return guard.execute<boolean>({
        operation: "acquire",
        namespace: keys.namespaceOf(key),
        run: async (client) => (await client.eval(RENEW_SCRIPT, [key], [token, ttlMs])) === 1,
        // A renewal that could not be attempted is reported as lost. The
        // client's response — stop presenting itself as the holder and re-read
        // — is the safe one either way, and pretending the claim survived is
        // how two people end up both believing they hold it.
        fallback: () => false,
      });
    },

    async release(key: Key, token: string): Promise<void> {
      await guard.execute<boolean>({
        operation: "release",
        namespace: keys.namespaceOf(key),
        run: async (client) => (await client.eval(RELEASE_SCRIPT, [key], [token])) === 1,
        // A lease that cannot be released expires on its own; that is what the
        // TTL is for.
        fallback: () => false,
      });
    },

    async read(key: Key): Promise<LeaseState | null> {
      const result = await guard.execute<[string, number] | null>({
        operation: "get",
        namespace: keys.namespaceOf(key),
        run: async (client) =>
          (await client.eval(READ_SCRIPT, [key], [])) as [string, number] | null,
        fallback: () => null,
        outcome: (value) => (value ? "ok" : "miss"),
      });

      if (!result) return null;

      return decode(result[0], result[1], now());
    },
  };
}

/**
 * Turns the stored value back into a holder, or `null`.
 *
 * `null` for anything unreadable — a value written by an older shape, a
 * truncated string — because the correct response to "there is something here
 * and we cannot tell whose it is" is identical to "nobody is editing": show no
 * banner and let the revision do its job.
 */
function decode(value: string, ttlMs: number, at: number): LeaseState | null {
  try {
    const stored = JSON.parse(value) as StoredLease;
    if (!stored.u) return null;

    return {
      holder: {
        userId: stored.u,
        ...(stored.n ? { displayName: stored.n } : {}),
      },
      ...(typeof stored.a === "number" ? { acquiredAt: stored.a } : {}),
      // A negative PTTL means "no expiry" or "no key"; neither should be
      // reported as an instant in the past, which a client would read as an
      // expired lease it may take.
      expiresAt: at + Math.max(ttlMs, 0),
    };
  } catch {
    return null;
  }
}
