import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { approvalQueueEntrySchema, rejectRoundSchema, roundSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { errorResponses, validationHook } from "../../../errors";
import { body, idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePermission } from "../../../middleware/principal";
import { serviceOf } from "./shared";

/**
 * Cashier approval (FEATURE-0304, EPIC-03/D5): the queue, approve and
 * reject. Approve and reject accept an `Idempotency-Key` (D9).
 */
export function approvalRoutes(deps: ApiDeps) {
  const service = serviceOf(deps);
  const approve = requirePermission(deps.guard, "service.round.approve");
  const refusals = {
    403: problem("Not allowed"),
    404: problem("No such round"),
    409: problem("This round was already handled"),
    422: problem("Some fields are not valid"),
    ...errorResponses,
  };
  const round = { description: "The round as decided", content: json(roundSchema) };

  const queue = createRoute({
    method: "get",
    path: "/approvals",
    operationId: "listApprovals",
    tags: ["service"],
    summary: "Rounds waiting for the cashier, oldest first",
    middleware: [approve] as const,
    responses: {
      200: { description: "Pending rounds", content: json(z.array(approvalQueueEntrySchema)) },
      ...errorResponses,
    },
  });
  const approveRound = createRoute({
    method: "post",
    path: "/rounds/{id}/approve",
    operationId: "approveRound",
    tags: ["service"],
    summary: "Approve a round: one ticket per station with items",
    middleware: [approve, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders },
    responses: { 200: round, ...refusals },
  });
  const rejectRound = createRoute({
    method: "post",
    path: "/rounds/{id}/reject",
    operationId: "rejectRound",
    tags: ["service"],
    summary: "Send a round back to its owner with a reason",
    middleware: [approve, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders, ...body(rejectRoundSchema) },
    responses: { 200: round, ...refusals },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(queue, async (c) =>
      c.json({ data: await service().listApprovals(c.var.principal) }, 200),
    )
    .openapi(approveRound, async (c) => {
      const result = await service().approveRound(
        c.var.principal,
        c.req.valid("param").id,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(rejectRound, async (c) => {
      const result = await service().rejectRound(
        c.var.principal,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
