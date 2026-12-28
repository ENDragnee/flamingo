import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { replaceTableQrCodeSchema, tableQrCodeSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { ApiProblem, errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { requirePermission } from "../../../middleware/principal";

/**
 * The tables' QR codes (FEATURE-0806, EPIC-08/D19):
 * `deps.modules?.venue?.qrCodes`. Both routes list `venue.table.manage` in
 * `middleware`, before the body is read (D8). The staff table view
 * (`diningTableSchema`) never carries a code; only these do.
 */
export function qrCodeRoutes(deps: ApiDeps) {
  const qrCodes = () => {
    const group = deps.modules?.venue?.qrCodes;
    if (!group) throw new ApiProblem("unavailable", "Table QR codes are not configured");
    return group;
  };
  const manage = requirePermission(deps.guard, "venue.table.manage");

  const list = createRoute({
    method: "get",
    path: "/venue/tables/qr-codes",
    operationId: "listTableQrCodes",
    tags: ["venue"],
    summary: "Every live table's QR link, for printing",
    middleware: [manage] as const,
    responses: {
      200: {
        description: "Live tables' links, as the tables list orders them",
        content: json(z.array(tableQrCodeSchema)),
      },
      403: problem("Not allowed"),
      ...errorResponses,
    },
  });
  const replace = createRoute({
    method: "post",
    path: "/venue/tables/{id}/qr-code",
    operationId: "replaceTableQrCode",
    tags: ["venue"],
    summary: "Replace a table's QR code; the printed one stops working",
    middleware: [manage] as const,
    request: { params: idParam, ...body(replaceTableQrCodeSchema) },
    responses: {
      200: {
        description: "The table's new link",
        content: json(tableQrCodeSchema),
      },
      403: problem("Not allowed"),
      404: problem("No such table"),
      409: problem("Changed since it was loaded"),
      422: problem("Some fields are not valid"),
      ...errorResponses,
    },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(list, async (c) => {
      const result = await qrCodes().list(c.var.principal, c.req.raw.headers);
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(replace, async (c) => {
      const { id } = c.req.valid("param");
      const result = await qrCodes().replace(
        c.var.principal,
        id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
