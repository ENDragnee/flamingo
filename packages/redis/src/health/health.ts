import type { Guard } from "../client/guard";
import type { RedisHealth } from "../client/types";

export interface HealthDeps {
  guard: Guard;
  now: () => number;
}

/**
 * A snapshot, not an HTTP response.
 *
 * The app decides what a degraded Redis means for a probe. A package that
 * shaped a response body would have grown a framework.
 */
export function createHealthCheck(deps: HealthDeps) {
  const { guard, now } = deps;

  return async function health(): Promise<RedisHealth> {
    const startedAt = now();

    try {
      await guard.executeOrThrow<string>({
        operation: "ping",
        namespace: "health",
        run: (client) => client.ping(),
      });
    } catch (error) {
      return {
        status: "down",
        latencyMs: now() - startedAt,
        error: error instanceof Error ? error.message : String(error),
      };
    }

    const latencyMs = now() - startedAt;

    // One `INFO` for every field rather than one per section. Best-effort: a
    // server that answers PING but not INFO is still usable, so the stats are
    // additive and never part of the verdict.
    const info = await guard.execute<string>({
      operation: "ping",
      namespace: "health",
      run: (client) => client.info(),
      fallback: () => "",
    });

    const evictedKeys = readNumber(info, "evicted_keys");

    return {
      // Evictions on an instance configured `noeviction` by design mean a
      // rate-limit counter or a lock has silently disappeared. Degraded, not
      // healthy, even though every command still answers.
      status: evictedKeys !== undefined && evictedKeys > 0 ? "degraded" : "up",
      latencyMs,
      evictedKeys,
      usedMemoryBytes: readNumber(info, "used_memory"),
      connectedClients: readNumber(info, "connected_clients"),
      maxmemoryPolicy: readString(info, "maxmemory_policy"),
    };
  };
}

/** `INFO` is `field:value` lines separated by CRLF. */
function readNumber(info: string, field: string): number | undefined {
  const raw = readString(info, field);
  if (raw === undefined) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function readString(info: string, field: string): string | undefined {
  const match = new RegExp(`^${field}:(.+)$`, "m").exec(info);
  return match?.[1]?.trim();
}
