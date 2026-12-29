import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps } from "../../deps";
import { validationHook } from "../../errors";
import { historyRoutes } from "./routes/history";
import { itemRoutes } from "./routes/items";
import { movementRoutes } from "./routes/movements";
import { recipeRoutes } from "./routes/recipes";
import { servingsRoutes } from "./routes/servings";

export type {
  StockHistoryDeps,
  StockItemDeps,
  StockModuleDeps,
  StockMovementDeps,
  StockRecipeDeps,
  StockServingsDeps,
} from "./deps";

/**
 * The stock module's `/api/v1` routes (EPIC-09/D1, D16), one file per
 * lane, under `/stock` (tag `stock`): items, recipes, servings left,
 * deliveries, waste and counts, then the history. Every route lists its
 * permission in `middleware`, so a caller without it, or with `stock`
 * switched off, gets 403 before the query or body is read (D10). Each
 * answers `unavailable` until its lane's group is wired.
 */
export function stockModule(deps: ApiDeps) {
  return new OpenAPIHono({ defaultHook: validationHook })
    .route("/", itemRoutes(deps))
    .route("/", recipeRoutes(deps))
    .route("/", servingsRoutes(deps))
    .route("/", movementRoutes(deps))
    .route("/", historyRoutes(deps));
}
