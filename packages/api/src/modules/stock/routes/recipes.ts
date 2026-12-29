import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { recipeListSchema, recipeQuerySchema, setRecipeSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { validationHook } from "../../../errors";
import { body, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { stockRefusals, stockRouting } from "./shared";

const serveParam = z.object({ serveId: z.string().min(1) });

/**
 * Recipes per serve (FEATURE-0903; EPIC-09/D9, D16):
 * `deps.modules?.stock?.recipes`, on `stock.recipe.manage` in `middleware`
 * before the query or body is read. The save accepts an `Idempotency-Key`.
 */
export function recipeRoutes(deps: ApiDeps) {
  const route = stockRouting(deps);
  const recipes = () => route.group("recipes", "Recipes");
  const manager = route.permission("stock.recipe.manage");

  const list = createRoute({
    method: "get",
    path: "/stock/recipes",
    operationId: "listRecipes",
    tags: ["stock"],
    summary: "A menu item's live serves with their recipes and servings left",
    middleware: [manager] as const,
    request: { query: recipeQuerySchema },
    responses: {
      200: { description: "The item's serves and recipes", content: json(recipeListSchema) },
      ...stockRefusals,
    },
  });
  const set = createRoute({
    method: "put",
    path: "/stock/recipes/{serveId}",
    operationId: "setRecipe",
    tags: ["stock"],
    summary: "Replace a serve's recipe; an empty list stops tracking it",
    middleware: [manager, idempotent(deps)] as const,
    request: { params: serveParam, headers: idempotencyHeaders, ...body(setRecipeSchema) },
    responses: {
      200: { description: "The item's serves and recipes, saved", content: json(recipeListSchema) },
      409: problem(
        "The serve is retired (`details.reason`: serve_retired), or it changed since it was loaded",
      ),
      ...stockRefusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(list, async (c) => {
      const result = await recipes().list(c.var.principal, c.req.valid("query"), c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(set, async (c) => {
      const { serveId } = c.req.valid("param");
      const result = await recipes().set(
        c.var.principal,
        serveId,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
