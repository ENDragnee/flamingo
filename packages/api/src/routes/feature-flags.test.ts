import { createAuthorizer, createGuard, type Principal } from "@waldo/authz";
import { fixedClock } from "@waldo/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";

const bartender: Principal = { id: "b1", roles: ["bartender"] };
const guard = createGuard({
  authenticate: async (headers) => (headers.get("cookie") === "session=b1" ? bartender : null),
  authorizer: createAuthorizer({ policies: [] }),
});
const clock = fixedClock("2026-12-19T08:00:00Z");

describe("GET /api/v1/feature-flags/effective", () => {
  const { app } = createApp({
    clock,
    guard,
    featureFlags: {
      effective: async (principal) => [
        { key: "stock", enabled: principal.roles.includes("bartender") },
      ],
    },
  });

  it("answers the caller's flags", async () => {
    const res = await app.request("/api/v1/feature-flags/effective", {
      headers: { cookie: "session=b1" },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: [{ key: "stock", enabled: true }] });
  });

  it("needs a signed-in caller", async () => {
    expect((await app.request("/api/v1/feature-flags/effective")).status).toBe(401);
  });

  it("answers unavailable when the app did not configure flags", async () => {
    const { app: bare } = createApp({ clock });
    const res = await bare.request("/api/v1/feature-flags/effective");
    expect(res.status).toBe(503);
  });
});
