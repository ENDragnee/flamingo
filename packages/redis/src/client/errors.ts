/** Raised when the command connection cannot serve and no fallback applies. */
export class RedisUnavailableError extends Error {
  override readonly name = "RedisUnavailableError";

  constructor(
    message: string,
    readonly reason: "timeout" | "short-circuited" | "error",
    override readonly cause?: unknown,
  ) {
    super(message);
  }
}

/** Raised when a key or channel segment would produce an unusable key. */
export class RedisKeyError extends Error {
  override readonly name = "RedisKeyError";
}

/**
 * Whether retrying could plausibly succeed.
 *
 * Used to decide what gets logged as a warning and what gets reported as an
 * error: a `LOADING`/`CLUSTERDOWN`/socket failure is the deployment moving
 * underneath us, while a `WRONGTYPE` or a script error is a bug in this
 * package that a retry will reproduce forever.
 */
export function isTransientRedisError(error: unknown): boolean {
  if (error instanceof RedisUnavailableError) return error.reason !== "error";
  if (!(error instanceof Error)) return false;

  const code = (error as { code?: unknown }).code;
  if (typeof code === "string" && TRANSIENT_CODES.has(code)) return true;

  return TRANSIENT_PREFIXES.some((prefix) => error.message.startsWith(prefix));
}

const TRANSIENT_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EPIPE",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENOTFOUND",
]);

const TRANSIENT_PREFIXES = [
  "LOADING",
  "CLUSTERDOWN",
  "TRYAGAIN",
  "MASTERDOWN",
  "READONLY",
  "Connection is closed",
  "Stream isn't writeable",
  "Command timed out",
];
