import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../deps";
import { validationHook } from "../errors";
import { approvalRoutes } from "./service-approval";
import { billRoutes } from "./service-bills";
import { roundRoutes } from "./service-rounds";

/** Table service (EPIC-03): one group of routes per feature. */
export function serviceRoutes(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", billRoutes(deps))
    .route("/", roundRoutes(deps))
    .route("/", approvalRoutes(deps));
}
