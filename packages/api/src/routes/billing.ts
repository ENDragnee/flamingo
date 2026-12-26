import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../deps";
import { validationHook } from "../errors";
import { paymentRoutes } from "./billing-payments";
import { splitRoutes } from "./billing-splits";

/** Bill payment (EPIC-04): one group of routes per feature. */
export function billingRoutes(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", paymentRoutes(deps))
    .route("/", splitRoutes(deps));
}
