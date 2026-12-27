import { Hono } from "hono";
import type { ApiDeps } from "../deps";
import { ApiProblem } from "../errors";

const PROVIDERS = ["chapa", "yagoutpay", "simulated"] as const;
type Provider = (typeof PROVIDERS)[number];
const isProvider = (value: string): value is Provider =>
  (PROVIDERS as readonly string[]).includes(value);

/**
 * `POST /api/webhooks/payments/{provider}` (EPIC-04/D8): public, outside
 * `/api/v1` and its OpenAPI document, authenticated by the provider's
 * signature over the raw body, which is passed on unchanged. A bad
 * signature is 401; once the event is stored the answer is 200, whatever
 * settlement decides, so the provider stops retrying.
 */
export function webhookRoutes(deps: ApiDeps) {
  const app = new Hono();
  app.post("/payments/:provider", async (c) => {
    const provider = c.req.param("provider");
    if (!isProvider(provider)) throw new ApiProblem("not_found", "No such payment provider");
    if (!deps.webhooks) throw new ApiProblem("unavailable", "Payments are not configured");
    const headers: Record<string, string> = {};
    c.req.raw.headers.forEach((value, name) => {
      headers[name.toLowerCase()] = value;
    });
    const rawBody = new Uint8Array(await c.req.arrayBuffer());
    const result = await deps.webhooks.payments(provider, { headers, rawBody });
    if (!result.ok) throw new ApiProblem(result.error.code, result.error.message);
    c.header("cache-control", "no-store");
    return c.json({ data: result.value }, 200);
  });
  return app;
}
