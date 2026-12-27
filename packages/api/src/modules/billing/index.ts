import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { adjustmentRoutes } from "./routes/adjustments";
import { chargeRoutes } from "./routes/charges";
import { dayCloseRoutes } from "./routes/day-close";
import { paymentRoutes } from "./routes/payments";
import { paymentAdminRoutes } from "./routes/review";
import { splitRoutes } from "./routes/splits";
import { voidRoutes } from "./routes/void";

export type { BillingModuleDeps } from "./deps";

/**
 * The billing module's `/api/v1` routes: bill payment (EPIC-04), one group
 * of routes per feature, in the OpenAPI document's order (EPIC-11/D4).
 */
export function billingModule(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", paymentRoutes(deps))
    .route("/", splitRoutes(deps))
    .route("/", adjustmentRoutes(deps))
    .route("/", voidRoutes(deps))
    .route("/", dayCloseRoutes(deps))
    .route("/", chargeRoutes(deps))
    .route("/", paymentAdminRoutes(deps));
}
