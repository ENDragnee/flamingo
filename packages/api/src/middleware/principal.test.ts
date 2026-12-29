import { createGuard } from "@waldo/authz";
import { createStaffAccess, type PermissionKey, type StaffActor } from "@waldo/capabilities";
import { FEATURE_FLAG_KEYS } from "@waldo/contracts";
import { fixedClock } from "@waldo/shared";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { createApp, handleError } from "../app";
import { actor, guardFor, signedInAs } from "../testing";
import { requirePermission, requirePermissionInAnyScope, requirePrincipal } from "./principal";

const guard = guardFor(
  actor("c1", "cashier", [{ permission: "service.round.approve" }]),
  actor("b1", "bartender", [{ permission: "service.ticket.advance", scope: "bar" }]),
  actor("t1", "cashier", [{ permission: "service.round.approve" }], true),
);

const app = new Hono()
  .basePath("/api/v1")
  .get("/me", requirePrincipal(guard), (c) => c.json({ data: { id: c.var.principal.id } }))
  .post("/rounds/approve", requirePermission(guard, "service.round.approve"), (c) =>
    c.json({ data: { by: c.var.principal.id } }),
  )
  .post("/kitchen/advance", requirePermission(guard, "service.ticket.advance", "kitchen"), (c) =>
    c.json({ data: {} }),
  )
  .post("/bar/advance", requirePermission(guard, "service.ticket.advance", "bar"), (c) =>
    c.json({ data: {} }),
  );
app.onError(handleError);

const post = (path: string, id: string) =>
  app.request(`/api/v1${path}`, { method: "POST", headers: signedInAs(id) });

describe("requirePrincipal and requirePermission", () => {
  it("answers 401 unauthenticated when signed out", async () => {
    const res = await app.request("/api/v1/me");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: { code: "unauthenticated", message: "Sign in to continue" },
    });
  });

  it("passes the principal to the handler", async () => {
    const me = await app.request("/api/v1/me", { headers: signedInAs("c1") });
    expect(await me.json()).toEqual({ data: { id: "c1" } });
    expect(await (await post("/rounds/approve", "c1")).json()).toEqual({ data: { by: "c1" } });
  });

  it("answers 403 forbidden without the permission, or for another scope", async () => {
    const res = await post("/rounds/approve", "b1");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: "forbidden", message: "You do not have permission to do this" },
    });
    expect((await post("/kitchen/advance", "b1")).status).toBe(403);
    expect((await post("/bar/advance", "b1")).status).toBe(200);
  });

  it("tells an account with a temporary password where to change it", async () => {
    const res = await post("/rounds/approve", "t1");
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({
      error: { code: "forbidden", details: { redirectTo: "/change-password" } },
    });
  });
});

describe("authHandler", () => {
  it("sends /api/auth/* to the auth handler and leaves it out otherwise", async () => {
    const seen: string[] = [];
    const { app: withAuth } = createApp({
      clock: fixedClock("2026-12-19T08:00:00Z"),
      authHandler: async (request) => {
        seen.push(new URL(request.url).pathname);
        return new Response("auth", { status: 200 });
      },
    });
    expect(
      await (await withAuth.request("/api/auth/sign-in/email", { method: "POST" })).text(),
    ).toBe("auth");
    expect(seen).toEqual(["/api/auth/sign-in/email"]);

    const { app: without } = createApp({ clock: fixedClock("2026-12-19T08:00:00Z") });
    expect((await without.request("/api/auth/get-session")).status).toBe(404);
  });
});

describe("requirePermissionInAnyScope", () => {
  const on = new Set<string>(FEATURE_FLAG_KEYS);
  const off = new Set<string>(FEATURE_FLAG_KEYS.filter((key) => key !== "stock"));
  const staff: StaffActor[] = [
    { ...actor("b1", "bartender", [{ permission: "stock.item.view", scope: "bar" }]), flags: on },
    { ...actor("k1", "kitchen", [{ permission: "stock.item.view", scope: "kitchen" }]), flags: on },
    { ...actor("a1", "admin", "*"), flags: on },
    { ...actor("a0", "admin", "*"), flags: off },
    { ...actor("w1", "waiter", [{ permission: "menu.item.view" }]), flags: on },
  ];
  const denied: string[] = [];
  const stockGuard = createGuard<StaffActor, PermissionKey>({
    access: createStaffAccess(),
    authenticate: async (headers) =>
      staff.find(({ id }) => headers.get("cookie") === `session=${id}`) ?? null,
    onDenied: ({ principal, decision }) => {
      denied.push(`${principal.id} ${decision.scope} ${decision.reason}`);
    },
  });
  const scoped = new Hono()
    .basePath("/api/v1")
    .get(
      "/stock",
      requirePermissionInAnyScope(stockGuard, "stock.item.view", ["bar", "kitchen"]),
      (c) => c.json({ data: { by: c.var.principal.id } }),
    );
  scoped.onError(handleError);
  const get = (id: string) => scoped.request("/api/v1/stock", { headers: signedInAs(id) });

  it("lets through whoever holds it in one of the scopes, recording no refusal", async () => {
    for (const id of ["b1", "k1", "a1"]) {
      const res = await get(id);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ data: { by: id } });
    }
    expect(denied).toEqual([]);
  });

  it("refuses everyone else once, with the guard's own reason", async () => {
    const waiter = await get("w1");
    expect(waiter.status).toBe(403);
    const admin = await get("a0");
    expect(admin.status).toBe(403);
    expect(denied).toEqual(["w1 bar not-granted", "a0 bar module-off"]);
    expect((await scoped.request("/api/v1/stock")).status).toBe(401);
  });
});
