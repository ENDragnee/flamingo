import { createApiHandler } from "@waldo/api";
import { systemClock } from "@waldo/shared";
import { auth, guard } from "@/server/auth";

/**
 * Every `/api/*` request goes to the Hono app in `@waldo/api`
 * (ARCH-004 §3), including `/api/auth/*`, which it passes to Better Auth.
 * It reads the request, so each call is dynamic.
 */
const handler = createApiHandler({ clock: systemClock, authHandler: auth.handler, guard });

export {
  handler as DELETE,
  handler as GET,
  handler as HEAD,
  handler as PATCH,
  handler as POST,
  handler as PUT,
};
