import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { stationQueueSchema, stationSchema, ticketSchema } from "@waldo/contracts";
import type { ApiDeps } from "../../../deps";
import { errorResponses, validationHook } from "../../../errors";
import { idParam, json, problem, unwrapped } from "../../../http";
import { idempotencyHeaders, idempotent } from "../../../middleware/idempotency";
import { requirePrincipal } from "../../../middleware/principal";
import { serviceOf } from "./shared";

/**
 * Station tickets (FEATURE-0305, EPIC-03/D6): the queue, mark ready and
 * counter serve. Each needs `service.ticket.advance` in the ticket's
 * station scope, which the use case checks once it knows the station.
 * Ready and counter serve accept an `Idempotency-Key` (D9).
 */
export function ticketRoutes(deps: ApiDeps) {
  const service = serviceOf(deps);
  const signedIn = requirePrincipal(deps.guard);
  const refusals = {
    403: problem("Not allowed: another station's ticket, or counter serve on someone else's bill"),
    404: problem("No such ticket"),
    409: problem("This ticket was already handled"),
    ...errorResponses,
  };
  const ticket = { description: "The ticket as saved", content: json(ticketSchema) };

  const queue = createRoute({
    method: "get",
    path: "/stations/{station}/tickets",
    operationId: "getStationQueue",
    tags: ["service"],
    summary: "A station's queue: queued, ready for pickup, and recently served",
    middleware: [signedIn] as const,
    request: { params: z.object({ station: stationSchema }) },
    responses: {
      200: { description: "The station's tickets", content: json(stationQueueSchema) },
      403: problem("Not allowed"),
      ...errorResponses,
    },
  });
  const ready = createRoute({
    method: "post",
    path: "/tickets/{id}/ready",
    operationId: "markTicketReady",
    tags: ["service"],
    summary: "Mark a ticket ready for pickup",
    middleware: [signedIn, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders },
    responses: { 200: ticket, ...refusals },
  });
  const counterServe = createRoute({
    method: "post",
    path: "/tickets/{id}/counter-serve",
    operationId: "counterServeTicket",
    tags: ["service"],
    summary: "Hand a bar ticket over at the counter: ready and served at once, own tab only",
    middleware: [signedIn, idempotent(deps)] as const,
    request: { params: idParam, headers: idempotencyHeaders },
    responses: { 200: ticket, ...refusals },
  });

  return new OpenAPIHono({ defaultHook: validationHook })
    .openapi(queue, async (c) =>
      c.json(
        { data: await service().stationQueue(c.var.principal, c.req.valid("param").station) },
        200,
      ),
    )
    .openapi(ready, async (c) => {
      const result = await service().markReady(
        c.var.principal,
        c.req.valid("param").id,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    })
    .openapi(counterServe, async (c) => {
      const result = await service().counterServe(
        c.var.principal,
        c.req.valid("param").id,
        c.req.raw.headers,
      );
      return c.json({ data: unwrapped(result) }, 200);
    });
}
