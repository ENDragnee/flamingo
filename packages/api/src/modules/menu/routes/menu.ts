import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createMenuCategorySchema,
  createMenuItemSchema,
  dataEnvelope,
  errorBodySchema,
  menuCategorySchema,
  menuItemSchema,
  menuServeInputSchema,
  orderableMenuSchema,
  reorderMenuCategoriesSchema,
  reorderMenuServesSchema,
  setMenuItemHiddenSchema,
  setMenuItemSoldOutSchema,
  updateMenuCategorySchema,
  updateMenuItemSchema,
  updateMenuServeSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { unwrapped } from "../../../http";
import { requirePermission, requirePrincipal } from "../../../middleware/principal";

const problem = (description: string) => ({
  description,
  content: { "application/json": { schema: errorBodySchema } },
});
const idParam = z.object({ id: z.string().min(1) });
const category = { "application/json": { schema: dataEnvelope(menuCategorySchema) } };
const categories = {
  "application/json": { schema: dataEnvelope(z.array(menuCategorySchema)) },
};
const item = { "application/json": { schema: dataEnvelope(menuItemSchema) } };
const serveParams = z.object({ id: z.string().min(1), serveId: z.string().min(1) });
const json = <T>(schema: T) => ({ required: true, content: { "application/json": { schema } } });

/** The menu catalog (EPIC-02): categories, items, serves and prices. */
export function menuRoutes(deps: ApiDeps) {
  const menu = () => {
    if (!deps.modules?.menu) throw new ApiProblem("unavailable", "The menu is not configured");
    return deps.modules.menu;
  };
  const manage = requirePermission(deps.guard, "menu.item.manage");
  // The sold-out grant is scoped to a station; the use case checks it
  // against the item's station.
  const signedIn = requirePrincipal(deps.guard);
  const refusals = {
    403: problem("Not allowed"),
    404: problem("No such category, item or serve"),
    409: problem("Changed since it was loaded, the name is taken, or refused by a menu rule"),
    422: problem("Some fields are not valid, such as nesting more than one level"),
    ...errorResponses,
  };

  const listOrderable = createRoute({
    method: "get",
    path: "/menu",
    operationId: "getOrderableMenu",
    tags: ["menu"],
    summary: "The menu to order from: live items and serves, sold out marked",
    middleware: [requirePermission(deps.guard, "menu.item.view")] as const,
    responses: {
      200: {
        description: "Categories in order, nested once, without hidden items or retired serves",
        content: { "application/json": { schema: dataEnvelope(orderableMenuSchema) } },
      },
      403: problem("Not allowed"),
      ...errorResponses,
    },
  });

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

  const listItems = createRoute({
    method: "get",
    path: "/menu/items",
    operationId: "listMenuItems",
    tags: ["menu"],
    summary: "Every item, hidden and sold out ones too, with every serve",
    middleware: [manage] as const,
    responses: {
      200: {
        description: "Items in category order, then by name",
        content: { "application/json": { schema: dataEnvelope(z.array(menuItemSchema)) } },
      },
      ...errorResponses,
    },
  });

  const createItem = createRoute({
    method: "post",
    path: "/menu/items",
    operationId: "createMenuItem",
    tags: ["menu"],
    summary: "Add an item with its serves, or with one price for a single Regular serve",
    middleware: [manage] as const,
    request: { body: json(createMenuItemSchema) },
    responses: { 201: { description: "The new item", content: item }, ...refusals },
  });

  const updateItem = createRoute({
    method: "patch",
    path: "/menu/items/{id}",
    operationId: "updateMenuItem",
    tags: ["menu"],
    summary: "Edit an item's name, category, station, description and tags",
    middleware: [manage] as const,
    request: { params: idParam, body: json(updateMenuItemSchema) },
    responses: { 200: { description: "The item as saved", content: item }, ...refusals },
  });

  const addServe = createRoute({
    method: "post",
    path: "/menu/items/{id}/serves",
    operationId: "addMenuServe",
    tags: ["menu"],
    summary: "Add a serve with its price at the end of the item's serves",
    middleware: [manage] as const,
    request: { params: idParam, body: json(menuServeInputSchema) },
    responses: { 201: { description: "The item with its serves", content: item }, ...refusals },
  });

  const reorderServes = createRoute({
    method: "put",
    path: "/menu/items/{id}/serves/order",
    operationId: "reorderMenuServes",
    tags: ["menu"],
    summary: "Put the item's live serves in a new order",
    middleware: [manage] as const,
    request: { params: idParam, body: json(reorderMenuServesSchema) },
    responses: { 200: { description: "The item with its serves", content: item }, ...refusals },
  });

  const updateServe = createRoute({
    method: "patch",
    path: "/menu/items/{id}/serves/{serveId}",
    operationId: "updateMenuServe",
    tags: ["menu"],
    summary: "Rename a serve or change its price",
    middleware: [manage] as const,
    request: { params: serveParams, body: json(updateMenuServeSchema) },
    responses: { 200: { description: "The item with its serves", content: item }, ...refusals },
  });

  const retireServe = createRoute({
    method: "post",
    path: "/menu/items/{id}/serves/{serveId}/retire",
    operationId: "retireMenuServe",
    tags: ["menu"],
    summary: "Stop selling a serve; it stays on past bills",
    middleware: [manage] as const,
    request: { params: serveParams },
    responses: { 200: { description: "The item with its serves", content: item }, ...refusals },
  });

  const setSoldOut = createRoute({
    method: "put",
    path: "/menu/items/{id}/sold-out",
    operationId: "setMenuItemSoldOut",
    tags: ["menu"],
    summary: "Mark an item sold out, or available again",
    description:
      "Needs `menu.item.mark-sold-out` in the scope of the item's station: bartenders bar items, kitchen staff kitchen items, cashier and admin any.",
    middleware: [signedIn] as const,
    request: { params: idParam, body: json(setMenuItemSoldOutSchema) },
    responses: { 200: { description: "The item as saved", content: item }, ...refusals },
  });

  const setHidden = createRoute({
    method: "put",
    path: "/menu/items/{id}/hide",
    operationId: "setMenuItemHidden",
    tags: ["menu"],
    summary: "Hide an item from every menu, or show it again",
    middleware: [manage] as const,
    request: { params: idParam, body: json(setMenuItemHiddenSchema) },
    responses: { 200: { description: "The item as saved", content: item }, ...refusals },
  });

  const deleteItem = createRoute({
    method: "delete",
    path: "/menu/items/{id}",
    operationId: "deleteMenuItem",
    tags: ["menu"],
    summary: "Delete an item that was never on a bill",
    description:
      'An item on a bill is refused with 409 `conflict` and `details: { offer: "hide" }`: hide it instead.',
    middleware: [manage] as const,
    request: { params: idParam },
    responses: { 200: { description: "The item as it was", content: item }, ...refusals },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(listOrderable, async (c) =>
      c.json({ data: await menu().listOrderable(c.var.principal) }, 200),
    )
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
    })
    .openapi(listItems, async (c) => c.json({ data: await menu().listItems(c.var.principal) }, 200))
    .openapi(createItem, async (c) => {
      const result = await menu().createItem(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(updateItem, async (c) => {
      const { id } = c.req.valid("param");
      const result = await menu().updateItem(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(addServe, async (c) => {
      const { id } = c.req.valid("param");
      const result = await menu().addServe(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(reorderServes, async (c) => {
      const { id } = c.req.valid("param");
      const result = await menu().reorderServes(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(updateServe, async (c) => {
      const { id, serveId } = c.req.valid("param");
      const result = await menu().updateServe(
        c.var.principal,
        id,
        serveId,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(retireServe, async (c) => {
      const { id, serveId } = c.req.valid("param");
      const result = await menu().retireServe(c.var.principal, id, serveId, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(setSoldOut, async (c) => {
      const { id } = c.req.valid("param");
      const result = await menu().setSoldOut(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(setHidden, async (c) => {
      const { id } = c.req.valid("param");
      const result = await menu().setHidden(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(deleteItem, async (c) => {
      const { id } = c.req.valid("param");
      const result = await menu().deleteItem(c.var.principal, id, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    });
}
