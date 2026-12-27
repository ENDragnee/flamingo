import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  assignWaiterSchema,
  createDiningTableSchema,
  createSectionSchema,
  dataEnvelope,
  diningTableSchema,
  errorBodySchema,
  reorderSectionsSchema,
  sectionSchema,
  shareEvenlyResultSchema,
  updateDiningTableSchema,
  updateSectionSchema,
} from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { unwrapped } from "../../../http";
import { requirePermission } from "../../../middleware/principal";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema: dataEnvelope(schema) },
});
const problem = (description: string) => ({
  description,
  content: { "application/json": { schema: errorBodySchema } },
});
const body = <T extends z.ZodType>(schema: T) => ({
  body: { required: true, content: { "application/json": { schema } } },
});
const idParam = z.object({ id: z.string().min(1) });

/** Sections and tables (FEATURE-0206, EPIC-02/D7 and D8) and their waiters (FEATURE-0207, D9). */
export function venueRoutes(deps: ApiDeps) {
  const venue = () => {
    if (!deps.modules?.venue)
      throw new ApiProblem("unavailable", "Sections and tables are not configured");
    return deps.modules.venue;
  };
  const manage = requirePermission(deps.guard, "venue.table.manage");
  const assign = requirePermission(deps.guard, "venue.table.assign");
  const refusals = {
    403: problem("Not allowed"),
    404: problem("No such section or table"),
    409: problem(
      "Changed since it was loaded, a name or label already in use, or still in use: a section with tables, a table with an open bill or a reservation that has not ended",
    ),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  };
  const section = { description: "The section as saved", content: json(sectionSchema) };
  const table = { description: "The table as saved", content: json(diningTableSchema) };

  const listSections = createRoute({
    method: "get",
    path: "/venue/sections",
    operationId: "listSections",
    tags: ["venue"],
    summary: "Every live section, in floor order",
    middleware: [manage] as const,
    responses: {
      200: { description: "Live sections", content: json(z.array(sectionSchema)) },
      ...errorResponses,
    },
  });
  const addSection = createRoute({
    method: "post",
    path: "/venue/sections",
    operationId: "createSection",
    tags: ["venue"],
    summary: "Add a section after the others",
    middleware: [manage] as const,
    request: body(createSectionSchema),
    responses: { 201: section, ...refusals },
  });
  const reorderSections = createRoute({
    method: "put",
    path: "/venue/sections/order",
    operationId: "reorderSections",
    tags: ["venue"],
    summary: "Put every live section in a new order",
    middleware: [manage] as const,
    request: body(reorderSectionsSchema),
    responses: {
      200: {
        description: "Live sections, in the new order",
        content: json(z.array(sectionSchema)),
      },
      ...refusals,
    },
  });
  const renameSection = createRoute({
    method: "patch",
    path: "/venue/sections/{id}",
    operationId: "updateSection",
    tags: ["venue"],
    summary: "Rename a section",
    middleware: [manage] as const,
    request: { params: idParam, ...body(updateSectionSchema) },
    responses: { 200: section, ...refusals },
  });
  const removeSection = createRoute({
    method: "delete",
    path: "/venue/sections/{id}",
    operationId: "removeSection",
    tags: ["venue"],
    summary: "Remove a section that has no tables",
    middleware: [manage] as const,
    request: { params: idParam },
    responses: {
      200: { description: "The section as it was", content: json(sectionSchema) },
      ...refusals,
    },
  });

  const listTables = createRoute({
    method: "get",
    path: "/venue/tables",
    operationId: "listTables",
    tags: ["venue"],
    summary: "Every live table, with its waiter and whether it may be removed",
    middleware: [manage] as const,
    responses: {
      200: {
        description: "Live tables by section, then label",
        content: json(z.array(diningTableSchema)),
      },
      ...errorResponses,
    },
  });
  const createTable = createRoute({
    method: "post",
    path: "/venue/tables",
    operationId: "createTable",
    tags: ["venue"],
    summary: "Add a table to a section",
    middleware: [manage] as const,
    request: body(createDiningTableSchema),
    responses: { 201: table, ...refusals },
  });
  const updateTable = createRoute({
    method: "patch",
    path: "/venue/tables/{id}",
    operationId: "updateTable",
    tags: ["venue"],
    summary: "Change a table's label or seats, or move it to another section",
    middleware: [manage] as const,
    request: { params: idParam, ...body(updateDiningTableSchema) },
    responses: { 200: table, ...refusals },
  });
  const removeTable = createRoute({
    method: "delete",
    path: "/venue/tables/{id}",
    operationId: "removeTable",
    tags: ["venue"],
    summary: "Remove a table with no open bill and no reservation that has not ended",
    middleware: [manage] as const,
    request: { params: idParam },
    responses: {
      200: { description: "The table as removed", content: json(diningTableSchema) },
      ...refusals,
    },
  });

  const assignWaiter = createRoute({
    method: "put",
    path: "/venue/tables/{id}/waiter",
    operationId: "assignWaiter",
    tags: ["venue"],
    summary: "Give a table to an active waiter, or leave it unassigned",
    middleware: [assign] as const,
    request: { params: idParam, ...body(assignWaiterSchema) },
    responses: { 200: table, ...refusals },
  });
  const shareEvenly = createRoute({
    method: "post",
    path: "/venue/tables/share-evenly",
    operationId: "shareTablesEvenly",
    tags: ["venue"],
    summary: "Share every live table between the active waiters, in blocks",
    middleware: [assign] as const,
    responses: {
      200: {
        description: "Every live table with its waiter",
        content: json(shareEvenlyResultSchema),
      },
      ...refusals,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(listSections, async (c) =>
      c.json({ data: await venue().listSections(c.var.principal) }, 200),
    )
    .openapi(addSection, async (c) => {
      const result = await venue().addSection(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(reorderSections, async (c) => {
      const result = await venue().reorderSections(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(renameSection, async (c) => {
      const { id } = c.req.valid("param");
      const result = await venue().renameSection(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(removeSection, async (c) => {
      const { id } = c.req.valid("param");
      const result = await venue().removeSection(c.var.principal, id, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(listTables, async (c) =>
      c.json({ data: await venue().listTables(c.var.principal) }, 200),
    )
    .openapi(createTable, async (c) => {
      const result = await venue().createTable(
        c.var.principal,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 201);
    })
    .openapi(updateTable, async (c) => {
      const { id } = c.req.valid("param");
      const result = await venue().updateTable(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(removeTable, async (c) => {
      const { id } = c.req.valid("param");
      const result = await venue().removeTable(c.var.principal, id, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(assignWaiter, async (c) => {
      const { id } = c.req.valid("param");
      const result = await venue().assignWaiter(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(shareEvenly, async (c) => {
      const result = await venue().shareEvenly(c.var.principal, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    });
}
