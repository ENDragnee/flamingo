import { createApiHandler } from "@waldo/api";
import { after } from "next/server";
import { billing } from "@/server/api/billing";
import { calls } from "@/server/api/calls";
import { inn } from "@/server/api/inn";
import { lounge } from "@/server/api/lounge";
import { menu } from "@/server/api/menu";
import { notifications } from "@/server/api/notifications";
import { platform } from "@/server/api/platform";
import { reporting } from "@/server/api/reporting";
import { requests } from "@/server/api/requests";
import { service } from "@/server/api/service";
import { settings } from "@/server/api/settings";
import { staff } from "@/server/api/staff";
import { stock } from "@/server/api/stock";
import { venue } from "@/server/api/venue";
import { audit } from "@/server/audit";

/**
 * Every `/api/*` request goes to the Hono app in `@waldo/api`
 * (ARCH-004 §3), including `/api/auth/*`, which it passes to Better Auth.
 * It reads the request, so each call is dynamic. Each module's use cases
 * are wired in `src/server/api/<module>.ts` (EPIC-11/D5).
 */
const api = createApiHandler({
  ...platform,
  modules: {
    settings,
    staff,
    menu,
    venue,
    service,
    billing,
    notifications,
    calls,
    lounge,
    inn,
    reporting,
    requests,
    stock,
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
