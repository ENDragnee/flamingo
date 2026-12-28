import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { confirmRoutes } from "./routes/confirm";
import { queueRoutes } from "./routes/queue";

export type {
  RequestConfirmDeps,
  RequestFormsDeps,
  RequestQueueDeps,
  RequestsGuestDeps,
  RequestsModuleDeps,
  SubmittedForm,
} from "./deps";
export { requestsPublicRoutes } from "./public";

/**
 * The requests module's `/api/v1` routes (EPIC-08/D1), one file per
 * feature, under `/requests` (tag `requests`): the queue and decline, then
 * confirm. Every route lists its permissions in `middleware`, so a caller
 * without them, or with a module switched off, gets 403 before the query or
 * body is read (D8). The guest routes are in `public.ts`.
 */
export function requestsModule(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", queueRoutes(deps))
    .route("/", confirmRoutes(deps));
}
