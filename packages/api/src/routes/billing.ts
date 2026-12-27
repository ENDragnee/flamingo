import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../deps";
import { validationHook } from "../errors";
import { adjustmentRoutes } from "./billing-adjustments";
import { dayCloseRoutes } from "./billing-day-close";
import { paymentRoutes } from "./billing-payments";
import { splitRoutes } from "./billing-splits";
import { voidRoutes } from "./billing-void";

/** Bill payment (EPIC-04): one group of routes per feature. */
export function billingRoutes(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", paymentRoutes(deps))
    .route("/", splitRoutes(deps))
    .route("/", adjustmentRoutes(deps))
    .route("/", voidRoutes(deps))
    .route("/", dayCloseRoutes(deps));
}
