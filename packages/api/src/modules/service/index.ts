import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { approvalRoutes } from "./routes/approval";
import { billRoutes } from "./routes/bills";
import { floorRoutes } from "./routes/floor";
import { roundRoutes } from "./routes/rounds";
import { ticketRoutes } from "./routes/tickets";

export type { ServiceModuleDeps } from "./deps";

/**
 * The service module's `/api/v1` routes: table service (EPIC-03, EPIC-11/D4),
 * one group of routes per feature.
 */
export function serviceModule(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", billRoutes(deps))
    .route("/", roundRoutes(deps))
    .route("/", approvalRoutes(deps))
    .route("/", ticketRoutes(deps))
    .route("/", floorRoutes(deps));
}
