import { OpenAPIHono } from "@hono/zod-openapi";
import { isAuthenticationError, isAuthorizationError } from "@waldo/authz";
import type { ErrorHandler } from "hono";
import { defaultDeps, type ApiDeps, type ApiModules } from "./deps";
import { ApiProblem, problemResponse, validationHook } from "./errors";
import { billingModule } from "./modules/billing";
import { callsModule } from "./modules/calls";
import { innModule } from "./modules/inn";
import { loungeModule } from "./modules/lounge";
import { menuModule } from "./modules/menu";
import { notificationsModule } from "./modules/notifications";
import { reportingModule } from "./modules/reporting";
import { requestsModule, requestsPublicRoutes } from "./modules/requests";
import { serviceModule } from "./modules/service";
import { settingsModule } from "./modules/settings";
import { staffModule } from "./modules/staff";
import { stockModule } from "./modules/stock";
import { venueModule } from "./modules/venue";
import { cronRoutes } from "./platform/cron";
import { healthRoutes } from "./platform/health";
import { publicRoutes } from "./platform/public";
import { realtimeRoutes } from "./platform/realtime";
import { webhookRoutes } from "./platform/webhooks";

/**
 * Each module's `/api/v1` routes (EPIC-11/D4), mounted in this order. The
 * order is the OpenAPI document's: a new module goes at the end, and moving
 * one changes `openapi.json`.
 */
const MODULES = {
  settings: settingsModule,
  staff: staffModule,
  menu: menuModule,
  venue: venueModule,
  service: serviceModule,
  billing: billingModule,
  notifications: notificationsModule,
  calls: callsModule,
  lounge: loungeModule,
  inn: innModule,
  reporting: reportingModule,
  requests: requestsModule,
  stock: stockModule,
} satisfies Record<keyof ApiModules, (deps: ApiDeps) => OpenAPIHono>;

/** The `info` block of the OpenAPI document; the caller names its own API. */
export type ApiInfo = Parameters<OpenAPIHono["getOpenAPI31Document"]>[0]["info"];

/**
 * Turns a thrown error into the `{ error }` envelope: an `ApiProblem` as is,
 * `@waldo/authz`'s authentication and authorization errors as 401 and 403,
 * anything else as 500 without its details.
 */
export const handleError: ErrorHandler = (error, c) => {
  if (error instanceof ApiProblem) return problemResponse(c, error);
  if (isAuthenticationError(error))
    return problemResponse(c, new ApiProblem("unauthenticated", error.message));
  if (isAuthorizationError(error))
    return problemResponse(
      c,
      new ApiProblem("forbidden", error.message, error.decision.refusal?.details),
    );
  console.error(error);
  return problemResponse(c, new ApiProblem("internal", "Something went wrong"));
};

/**
 * Builds the Hono app: everything under `/api`. It has no `listen()`; Next.js
 * mounts `app.fetch` in `apps/web/src/app/api/[[...route]]/route.ts`, and
 * tests call `app.request()`.
 */
export function createApp(deps: ApiDeps = defaultDeps) {
  const v1 = new OpenAPIHono({ defaultHook: validationHook });
  v1.route("/", healthRoutes(deps));
  for (const routesOf of Object.values(MODULES)) v1.route("/", routesOf(deps));

  const app = new OpenAPIHono().basePath("/api");
  app.route("/v1", v1);
  app.route("/realtime", realtimeRoutes(deps));
  // Guests, signed out: outside the staff guard and the v1 document (FEATURE-0307).
  app.route("/public", publicRoutes(deps));
  // The website's request forms (EPIC-08/D1, D6), from the requests module.
  app.route("/public", requestsPublicRoutes(deps));
  // The scheduler, with CRON_SECRET (task 9.2).
  app.route("/cron", cronRoutes(deps));
  // Payment providers, signed (FEATURE-0410, EPIC-04/D8).
  app.route("/webhooks", webhookRoutes(deps));
  if (deps.authHandler) {
    const authHandler = deps.authHandler;
    app.on(["GET", "POST"], "/auth/*", (c) => authHandler(c.req.raw));
  }

  app.notFound((c) => problemResponse(c, new ApiProblem("not_found", "No such endpoint")));
  app.onError(handleError);

  return { app, v1 };
}

/** The OpenAPI 3.1 document for `/api/v1`. */
export function openApiDocument(
  info: ApiInfo,
  deps: ApiDeps = defaultDeps,
): ReturnType<OpenAPIHono["getOpenAPI31Document"]> {
  return createApp(deps).v1.getOpenAPI31Document({
    openapi: "3.1.0",
    info,
    servers: [{ url: "/api/v1" }],
  });
}

/** A fetch handler for any host: Next.js route handlers, a Node server, tests. */
export function createApiHandler(deps: ApiDeps = defaultDeps) {
  const { app } = createApp(deps);
  return (request: Request): Response | Promise<Response> => app.fetch(request);
}
