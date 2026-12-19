import { OpenAPIHono } from "@hono/zod-openapi";
import { isAuthenticationError, isAuthorizationError } from "@waldo/authz";
import type { ErrorHandler } from "hono";
import { defaultDeps, type ApiDeps } from "./deps";
import { ApiProblem, fieldErrors, problemResponse } from "./errors";
import { featureFlagRoutes } from "./routes/feature-flags";
import { healthRoutes } from "./routes/health";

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
    return problemResponse(c, new ApiProblem("forbidden", error.message));
  console.error(error);
  return problemResponse(c, new ApiProblem("internal", "Something went wrong"));
};

/**
 * Builds the Hono app: everything under `/api`. It has no `listen()`; Next.js
 * mounts `app.fetch` in `apps/web/src/app/api/[[...route]]/route.ts`, and
 * tests call `app.request()`.
 */
export function createApp(deps: ApiDeps = defaultDeps) {
  const v1 = new OpenAPIHono({
    // A body, query or param that fails its schema answers 422 { error }.
    defaultHook: (result, c) => {
      if (!result.success) {
        return problemResponse(
          c,
          new ApiProblem("validation", "Some fields are not valid", {
            fields: fieldErrors(result.error),
          }),
        );
      }
    },
  });
  v1.route("/", healthRoutes(deps));
  v1.route("/", featureFlagRoutes(deps));

  const app = new OpenAPIHono().basePath("/api");
  app.route("/v1", v1);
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
