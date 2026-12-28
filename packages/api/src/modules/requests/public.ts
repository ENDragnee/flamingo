import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { publicFormRoutes } from "./routes/public-forms";

export { requestsOpen } from "./open";

/**
 * The requests module's guest routes (EPIC-08/D1, D6), mounted by `app.ts`
 * on `/api/public` beside the guest call. They are outside the staff guard
 * and the `/api/v1` document: the public pages call them with `fetch` and
 * parse the answers with `@waldo/contracts`' schemas.
 */
export function requestsPublicRoutes(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook }).route("/", publicFormRoutes(deps));
}
