import { createServerEnv, envProblemsFrom, InvalidEnvError } from "@waldo/env/server";
import { featureFlagKeyEnum } from "@waldo/contracts";
import { isTimeZone } from "@waldo/shared";
import { z } from "zod";

/**
 * Flamingo's server settings (ARCH-006 §8, EPIC-01/D8). `next.config.ts`
 * calls `parseServerEnv` when the app starts, and `src/instrumentation.ts`
 * when the standalone server starts, so a missing or malformed setting stops
 * `next dev`, `next build`, `next start` and `server.js` with a list of what
 * to fix. Server code imports `env` from `@/env`, never `process.env`.
 *
 * Settings for later epics are added here when the code that reads them
 * lands.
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

      // Redis is used only when this is true (DEC-0037). Off, the app uses its
      // in-memory and Postgres fallbacks and ignores REDIS_URL.
      REDIS_ENABLED: z.stringbool().default(false),
      // Checked below, and only when Redis is on.
      REDIS_URL: z.string().optional(),
      REDIS_KEY_PREFIX: z.string().min(1).default("flamingo"),

      // Feature flags switched on by default for this deployment, comma-separated
      // (`stock`). An admin's stored setting wins over this (ARCH-006 §9).
      FEATURE_FLAGS: z
        .string()
        .default("")
        .transform((value) =>
          value
            .split(",")
            .map((key) => key.trim())
            .filter(Boolean),
        )
        .pipe(z.array(featureFlagKeyEnum)),

      // `Authorization: Bearer …` for `/api/cron/{job}` (ARCH-006 §6). Without
      // it, the jobs answer `unavailable`.
      CRON_SECRET: z
        .string()
        .min(32, "must be at least 32 characters; generate one with `openssl rand -base64 32`")
        .optional(),

      // Payment providers (EPIC-04/D12, DEC-0041). Each is off unless switched
      // on here, and then its keys are required. Keys never go in the
      // repository or the database.
      CHAPA_ENABLED: z.stringbool().default(false),
      CHAPA_SECRET_KEY: z.string().optional(),
      CHAPA_WEBHOOK_SECRET: z.string().optional(),
      YAGOUTPAY_ENABLED: z.stringbool().default(false),
      YAGOUTPAY_CLIENT_ID: z.string().optional(),
      YAGOUTPAY_CLIENT_SECRET: z.string().optional(),
      YAGOUTPAY_WEBHOOK_SECRET: z.string().optional(),
      // true: YagoutPay's sandbox and test keys; false: live. Required when on.
      YAGOUTPAY_SANDBOX: z.stringbool().optional(),
      // The provider with no network, for development, demos and the
      // end-to-end tests. Defaults to on outside production, off in it.
      PAYMENTS_SIMULATED_ENABLED: z.stringbool().optional(),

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
      !parsed.REDIS_ENABLED && {
        name: "REDIS_ENABLED",
        message: "must be true when REALTIME_DRIVER is redis-sse",
      },
    parsed.REDIS_ENABLED &&
      !parsed.REDIS_URL && {
        name: "REDIS_URL",
        message: "required when REDIS_ENABLED is true",
      },
    parsed.REDIS_ENABLED &&
      !!parsed.REDIS_URL &&
      !isRedisUrl(parsed.REDIS_URL) && {
        name: "REDIS_URL",
        message: "must be a redis:// or rediss:// URL",
      },
    ...required(parsed.CHAPA_ENABLED, "CHAPA_ENABLED", {
      CHAPA_SECRET_KEY: parsed.CHAPA_SECRET_KEY,
      CHAPA_WEBHOOK_SECRET: parsed.CHAPA_WEBHOOK_SECRET,
    }),
    ...required(parsed.YAGOUTPAY_ENABLED, "YAGOUTPAY_ENABLED", {
      YAGOUTPAY_CLIENT_ID: parsed.YAGOUTPAY_CLIENT_ID,
      YAGOUTPAY_CLIENT_SECRET: parsed.YAGOUTPAY_CLIENT_SECRET,
      YAGOUTPAY_WEBHOOK_SECRET: parsed.YAGOUTPAY_WEBHOOK_SECRET,
      YAGOUTPAY_SANDBOX: parsed.YAGOUTPAY_SANDBOX,
    }),
    parsed.YAGOUTPAY_ENABLED &&
      !parsed.BETTER_AUTH_URL.startsWith("https://") && {
        name: "BETTER_AUTH_URL",
        message:
          "must be an https:// URL when YAGOUTPAY_ENABLED is true (YagoutPay takes https return URLs only)",
      },
  ].filter((problem) => problem !== false);
  if (crossField.length > 0) throw new InvalidEnvError(crossField, HINT);

  // With Redis off, REDIS_URL is ignored even when it is set.
  return {
    ...parsed,
    REDIS_URL: parsed.REDIS_ENABLED ? parsed.REDIS_URL : undefined,
    PAYMENTS_SIMULATED_ENABLED:
      parsed.PAYMENTS_SIMULATED_ENABLED ?? parsed.NODE_ENV !== "production",
  };
}

/** One problem per key a switched-on provider is missing. */
function required(
  on: boolean,
  switchName: string,
  keys: Record<string, string | boolean | undefined>,
): { name: string; message: string }[] {
  if (!on) return [];
  return Object.entries(keys)
    .filter(([, value]) => value === undefined)
    .map(([name]) => ({ name, message: `required when ${switchName} is true` }));
}

function isRedisUrl(value: string): boolean {
  return /^rediss?:\/\//.test(value) && URL.canParse(value);
}

export type ServerEnv = ReturnType<typeof parseServerEnv>;
