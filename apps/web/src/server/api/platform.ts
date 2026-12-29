import type { ApiDeps } from "@waldo/api";
import { receiveWebhook, sweepCharges } from "@waldo/core/billing";
import { env } from "@/env";
import { auth, guard } from "@/server/auth";
import { cleanup } from "@/server/cleanup";
import { clock } from "@/server/clock";
import { nightAudit } from "@/server/api/inn/night-audit";
import { stockSync } from "@/server/api/stock/sync";
import { gatewayContext } from "@/server/context";
import { guestFlag } from "@/server/feature-flags";
import { idempotency } from "@/server/idempotency";
import { rateLimit } from "@/server/rate-limit";
import { outbox, realtime } from "@/server/realtime";

/**
 * The platform's dependencies for `@waldo/api` (EPIC-11/D5): sign-in, the
 * guard, idempotency, live updates, provider webhooks, rate limits, flags
 * for guests and the scheduler's jobs. The modules' use cases are wired in their own files.
 */
export const platform: Omit<ApiDeps, "modules"> = {
  clock,
  authHandler: auth.handler,
  guard,
  idempotency,
  realtime: { tokens: realtime.tokens, ...(realtime.stream ? { stream: realtime.stream } : {}) },
  // Provider webhooks, signed (FEATURE-0410).
  webhooks: {
    payments: async (provider, raw) => {
      const result = await receiveWebhook(gatewayContext(), provider, raw);
      return result.ok ? { ok: true, value: { ...result.value } } : result;
    },
  },
  rateLimit,
  // Flags for guests, who have no user and no role (EPIC-08/D7).
  guestFlag,
  // The scheduler's jobs (task 9.2).
  cron: {
    secret: env.CRON_SECRET,
    jobs: {
      cleanup,
      outbox: outbox.job,
      // Every minute (FEATURE-0410, EPIC-04/D8).
      "charges-sweep": () => sweepCharges(gatewayContext()),
      // Every hour (FEATURE-0604, EPIC-06/D12), wired in `inn/night-audit.ts`.
      ...(nightAudit ? { "night-audit": nightAudit } : {}),
      // Every minute (FEATURE-0907, EPIC-09/D19), wired in `stock/sync.ts`.
      ...(stockSync ? { "stock-sync": stockSync } : {}),
    },
  },
};
