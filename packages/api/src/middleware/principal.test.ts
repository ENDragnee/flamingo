import { createAuthorizer, createGuard, type Principal } from "@waldo/authz";
import { fixedClock } from "@waldo/shared";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { createApp, handleError } from "../app";
import { requireAction, requirePrincipal, type PrincipalVariables } from "./principal";

const cashier: Principal = { id: "c1", roles: ["cashier"] };
const guard = createGuard({
  authenticate: async (headers) => (headers.get("cookie") === "session=c1" ? cashier : null),
  authorizer: createAuthorizer({
    policies: [{ kind: "round", rules: [{ roles: ["cashier"], actions: ["approve"] }] }],
  }),
});

function appWithRoutes() {
  const app = new Hono<{ Variables: PrincipalVariables }>().basePath("/api/v1");
  app.onError(handleError);
  app.get("/me", requirePrincipal(guard), (c) => c.json({ data: { id: c.var.principal.id } }));
  app.post("/rounds/:id/approve", requireAction(guard, { kind: "round" }, "approve"), (c) =>
    c.json({ data: { ok: true } }),
  );
  app.post("/rounds/:id/void", requireAction(guard, { kind: "round" }, "void"), (c) =>
    c.json({ data: {} }),
  );
  return app;
}

describe("requirePrincipal and requireAction", () => {
  const app = appWithRoutes();
  const signedIn = { headers: { cookie: "session=c1" } };

  it("answers 401 unauthenticated when signed out", async () => {
    const res = await app.request("/api/v1/me");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: { code: "unauthenticated", message: "Sign in to continue" },
    });
  });

  it("passes the principal to the handler", async () => {
    const res = await app.request("/api/v1/me", signedIn);
    expect(await res.json()).toEqual({ data: { id: "c1" } });
  });

  it("answers 403 forbidden when the policy refuses", async () => {
    expect(
      (await app.request("/api/v1/rounds/r1/approve", { method: "POST", ...signedIn })).status,
    ).toBe(200);
    const res = await app.request("/api/v1/rounds/r1/void", { method: "POST", ...signedIn });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("forbidden");
  });
});

describe("authHandler", () => {
  it("sends /api/auth/* to the auth handler and leaves it out otherwise", async () => {
    const seen: string[] = [];
    const { app } = createApp({
      clock: fixedClock("2026-12-19T08:00:00Z"),
      authHandler: async (request) => {
        seen.push(new URL(request.url).pathname);
        return new Response("auth", { status: 200 });
      },
    });
    expect(await (await app.request("/api/auth/sign-in/email", { method: "POST" })).text()).toBe(
      "auth",
    );
    expect(seen).toEqual(["/api/auth/sign-in/email"]);

    const { app: without } = createApp({ clock: fixedClock("2026-12-19T08:00:00Z") });
    expect((await without.request("/api/auth/get-session")).status).toBe(404);
  });
});
