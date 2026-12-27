import type { Principal } from "@waldo/authz";
import { topicsFor, type StaffActor } from "@waldo/capabilities";
import { Hono } from "hono";
import type { ApiDeps } from "../deps";
import { ApiProblem } from "../errors";
import { requirePrincipal } from "../middleware/principal";

/**
 * `GET /api/realtime/token` (ARCH-004 §3): a listen-only token for the
 * topics the caller's permissions allow (`topicsFor`), nothing else. The
 * browser's realtime client asks here on connecting and before the token
 * ends, so a role edit applies from the next token. The body is the
 * transport's token request, not the `{ data }` envelope, because the client
 * reads it as is; it is outside `/api/v1` and its OpenAPI document.
 */
export function realtimeRoutes(deps: ApiDeps) {
  const app = new Hono<{ Variables: { principal: Principal } }>();
  app.get("/token", requirePrincipal(deps.guard), async (c) => {
    if (!deps.realtime) throw new ApiProblem("unavailable", "Live updates are not configured");
    const actor = c.var.principal as StaffActor;
    const token = await deps.realtime.tokens.issue({
      clientId: actor.id,
      topics: topicsFor(actor),
    });
    c.header("cache-control", "no-store");
    return c.json(token);
  });
  /**
   * `GET /api/realtime/stream?token=…` (ARCH-004 §3): the Server-Sent Events
   * transport (`redis-sse`). The signed token from `/token` names the topics,
   * so the stream reads no session; it ends with the token.
   */
  app.get("/stream", async (c) => {
    const stream = deps.realtime?.stream;
    if (!stream) throw new ApiProblem("unavailable", "Live updates are not streamed here");
    return stream(c.req.query("token") ?? null, c.req.raw.signal);
  });
  return app;
}
