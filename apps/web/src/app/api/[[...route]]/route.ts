import { createApiHandler } from "@waldo/api";
import { systemClock } from "@waldo/shared";
import { after } from "next/server";
import { audit } from "@/server/audit";
import { auth, guard } from "@/server/auth";
import { effectiveFlags } from "@/server/feature-flags";

/**
 * Every `/api/*` request goes to the Hono app in `@waldo/api`
 * (ARCH-004 §3), including `/api/auth/*`, which it passes to Better Auth.
 * It reads the request, so each call is dynamic.
 */
const api = createApiHandler({
  clock: systemClock,
  authHandler: auth.handler,
  guard,
  featureFlags: {
    effective: (principal) => effectiveFlags({ userId: principal.id, roles: principal.roles }),
  },
});

/**
 * Buffered audit entries (failed sign-ins, refusals) are written once the
 * response is sent. On a serverless host the process may stop soon after,
 * so the flush timer alone is not enough.
 */
async function handler(request: Request): Promise<Response> {
  const response = await api(request);
  if (audit.pendingCount() > 0) after(() => audit.flush());
  return response;
}

export {
  handler as DELETE,
  handler as GET,
  handler as HEAD,
  handler as PATCH,
  handler as POST,
  handler as PUT,
};
