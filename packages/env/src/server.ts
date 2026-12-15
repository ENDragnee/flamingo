import { createEnv, type StandardSchemaV1 } from "@t3-oss/env-core";
import type { ZodType } from "zod";

/**
 * Creates a validated, strongly-typed accessor for server-only env vars: the
 * Next.js server, scripts and tests. Never import this from code that ships to
 * the browser: `runtimeEnv` defaults to the real `process.env`, and nothing
 * here enforces a public prefix, so it holds real secrets.
 *
 * @example
 * export const env = createServerEnv({
 *   server: { DATABASE_URL: z.url(), BETTER_AUTH_SECRET: z.string().min(32) },
 * });
 */
export function createServerEnv<TServer extends Record<string, ZodType>>(config: {
  server: TServer;
  runtimeEnv?: Record<string, string | undefined>;
  emptyStringAsUndefined?: boolean;
  /**
   * Called with every failing setting instead of the default report, which
   * logs the raw issues and throws "Invalid environment variables". Must throw.
   */
  onValidationError?: (issues: readonly StandardSchemaV1.Issue[]) => never;
}) {
  // Explicit type arguments (rather than letting createEnv re-infer TServer
  // from `config.server`) are what keep the RETURN type precise — same
  // reasoning as createClientEnv's own explicit-type-arguments comment.
  // Without this, a `.default(...)`'d field's inferred type silently widens
  // to `unknown`.
  return createEnv<undefined, TServer>({
    server: config.server,
    runtimeEnv: config.runtimeEnv ?? process.env,
    emptyStringAsUndefined: config.emptyStringAsUndefined ?? true,
    isServer: true,
    ...(config.onValidationError ? { onValidationError: config.onValidationError } : {}),
  });
}

export { envProblemsFrom, InvalidEnvError, type EnvProblem } from "./issues";
