import { Hono } from "hono";
import type { ApiDeps } from "../deps";
import { ApiProblem } from "../errors";

/**
 * `/api/cron/{job}` (ARCH-004 §3, ARCH-006 §6): a scheduler (Vercel Cron, a
 * crontab line with `curl`) runs a job with `Authorization: Bearer
 * <secret>`. `GET` and `POST` both work, since schedulers differ. The answer
 * is `{ data }` with what the job did; it is outside `/api/v1` and its
 * OpenAPI document.
 */
export function cronRoutes(deps: ApiDeps) {
  const app = new Hono();
  app.on(["GET", "POST"], "/:job", async (c) => {
    const secret = deps.cron?.secret;
    if (!deps.cron || !secret)
      throw new ApiProblem("unavailable", "Scheduled jobs are not configured");
    const header = c.req.header("authorization") ?? "";
    if (!(await sameText(header, `Bearer ${secret}`))) {
      throw new ApiProblem("unauthenticated", "Scheduled jobs need the cron secret");
    }
    const job = Object.hasOwn(deps.cron.jobs, c.req.param("job"))
      ? deps.cron.jobs[c.req.param("job")]
      : undefined;
    if (!job) throw new ApiProblem("not_found", "No such job");
    c.header("cache-control", "no-store");
    return c.json({ data: await job() });
  });
  return app;
}

/** Compares the SHA-256 of both, so the time taken says nothing about the secret. */
async function sameText(a: string, b: string): Promise<boolean> {
  const digest = async (text: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  let difference = 0;
  for (let i = 0; i < x.length; i += 1) difference |= x[i]! ^ y[i]!;
  return difference === 0;
}
