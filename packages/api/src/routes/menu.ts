import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createMenuCategorySchema,
  dataEnvelope,
  errorBodySchema,
  menuCategorySchema,
  reorderMenuCategoriesSchema,
  updateMenuCategorySchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../deps";
import { ApiProblem, errorResponses, validationHook } from "../errors";
import { requirePermission } from "../middleware/principal";
import { unwrapped } from "./staff";

const problem = (description: string) => ({
  description,
  content: { "application/json": { schema: errorBodySchema } },
});
const idParam = z.object({ id: z.string().min(1) });
const category = { "application/json": { schema: dataEnvelope(menuCategorySchema) } };
const categories = {
  "application/json": { schema: dataEnvelope(z.array(menuCategorySchema)) },
};

/** The menu catalog (EPIC-02): categories, items, serves and prices. */
export function menuRoutes(deps: ApiDeps) {
  const menu = () => {
    if (!deps.menu) throw new ApiProblem("unavailable", "The menu is not configured");
    return deps.menu;
  };
  const manage = requirePermission(deps.guard, "menu.item.manage");
  const refusals = {
    403: problem("Not allowed"),
    404: problem("No such category"),
    409: problem("Changed since it was loaded, or the name is taken"),
    422: problem("Some fields are not valid, such as nesting more than one level"),
    ...errorResponses,
  };

  const listCategories = createRoute({
    method: "get",
    path: "/menu/categories",
    operationId: "listMenuCategories",
    tags: ["menu"],
    summary: "Every category, in menu order",
    middleware: [manage] as const,
    responses: {
      200: {
        description: "Each top-level category followed by its sub-categories",
        content: categories,
      },
      ...errorResponses,
    },
  });

  const createCategory = createRoute({
    method: "post",
    path: "/menu/categories",
    operationId: "createMenuCategory",
    tags: ["menu"],
    summary: "Add a category, at the top level or inside a top-level category",
    middleware: [manage] as const,
    request: {
      body: {
        required: true,
        content: { "application/json": { schema: createMenuCategorySchema } },
      },
    },
    responses: { 201: { description: "The new category", content: category }, ...refusals },
  });

  const updateCategory = createRoute({
    method: "patch",
    path: "/menu/categories/{id}",
    operationId: "updateMenuCategory",
    tags: ["menu"],
    summary: "Rename a category or move it to another group",
    middleware: [manage] as const,
    request: {
      params: idParam,
      body: {
        required: true,
        content: { "application/json": { schema: updateMenuCategorySchema } },
      },
    },
    responses: { 200: { description: "The category as saved", content: category }, ...refusals },
  });

  const reorderCategories = createRoute({
    method: "put",
    path: "/menu/categories/order",
    operationId: "reorderMenuCategories",
    tags: ["menu"],
    summary: "Put one group of sibling categories in a new order",
    middleware: [manage] as const,
    request: {
      body: {
        required: true,
        content: { "application/json": { schema: reorderMenuCategoriesSchema } },
      },
    },
    responses: {
      200: { description: "Every category, in the new menu order", content: categories },
      ...refusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(listCategories, async (c) =>
      c.json({ data: await menu().listCategories(c.var.principal) }, 200),
    )
    .openapi(createCategory, async (c) => {
      const result = await menu().createCategory(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(updateCategory, async (c) => {
      const { id } = c.req.valid("param");
      const result = await menu().updateCategory(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(reorderCategories, async (c) => {
      const result = await menu().reorderCategories(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
