import { createApiHandler } from "@waldo/api";

/**
 * Every `/api/*` request goes to the Hono app in `@waldo/api`
 * (docs/architecture §6.3). It reads the request, so each call is dynamic.
 */
const handler = createApiHandler();

export {
  handler as DELETE,
  handler as GET,
  handler as HEAD,
  handler as PATCH,
  handler as POST,
  handler as PUT,
};
