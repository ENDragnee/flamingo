import { createServerEnv, envProblemsFrom, InvalidEnvError } from "@waldo/env/server";
import { isTimeZone } from "@waldo/shared";
import { z } from "zod";

/**
 * Flamingo's server settings (architecture §8.8, design D8). `next.config.ts`
 * calls `parseServerEnv` when the app starts, so a missing or malformed
 * setting stops `next dev`, `next build` and `next start` with a list of what
 * to fix. Server code imports `env` from `@/env`, never `process.env`.
 *
 * Settings for later epics (payments, cron, seeding, feature flags) are added
 * here when the code that reads them lands.
 */

const HINT =
  "Copy .env.example to .env at the repository root and fill it in, or set these in the environment.";

export function parseServerEnv(runtimeEnv: Record<string, string | undefined>) {
  const parsed = createServerEnv({
    runtimeEnv,
    server: {
      NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

      DATABASE_URL: z
        .url()
        .refine(
          (url) => /^postgres(ql)?:\/\//.test(url),
          "must be a postgres:// or postgresql:// URL",
        ),
      DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),

      BETTER_AUTH_SECRET: z
        .string()
        .min(32, "must be at least 32 characters; generate one with `openssl rand -base64 32`"),
      BETTER_AUTH_URL: z.url(),

      REALTIME_DRIVER: z.enum(["ably", "redis-sse", "memory"]).default("ably"),
      ABLY_API_KEY: z.string().optional(),

      REDIS_URL: z.url().optional(),
      REDIS_KEY_PREFIX: z.string().min(1).default("flamingo"),

      VENUE_TIME_ZONE: z
        .string()
        .refine(isTimeZone, "must be an IANA time zone such as Africa/Addis_Ababa")
        .default("Africa/Addis_Ababa"),
    },
    onValidationError: (issues) => {
      throw new InvalidEnvError(envProblemsFrom(issues, runtimeEnv), HINT);
    },
  });

  // Rules that span two settings.
  const crossField = [
    parsed.REALTIME_DRIVER === "ably" &&
      !parsed.ABLY_API_KEY && {
        name: "ABLY_API_KEY",
        message: "required when REALTIME_DRIVER is ably (the default)",
      },
    parsed.REALTIME_DRIVER === "redis-sse" &&
      !parsed.REDIS_URL && {
        name: "REDIS_URL",
        message: "required when REALTIME_DRIVER is redis-sse",
      },
  ].filter((problem) => problem !== false);
  if (crossField.length > 0) throw new InvalidEnvError(crossField, HINT);

  return parsed;
}

export type ServerEnv = ReturnType<typeof parseServerEnv>;
