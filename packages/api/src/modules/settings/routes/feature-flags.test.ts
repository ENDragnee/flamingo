import type { UpdateFeatureFlag } from "@waldo/contracts";
import { err, fixedClock, ok } from "@waldo/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../app";
import type { FeatureFlagDeps } from "../deps";
import { actor, guardFor, signedInAs } from "../../../testing";

const clock = fixedClock("2026-12-19T08:00:00Z");
const updates: unknown[] = [];
beforeEach(() => {
  updates.length = 0;
});

const flags: FeatureFlagDeps = {
  effective: async ({ role }) => [{ key: "stock", enabled: role === "bartender" }],
  list: async () => [],
  update: async (by, key, input) => {
    updates.push([by.id, key]);
    if (input.version === 9) return err({ code: "record_changed", message: "Already handled" });
    const { version: _version, ...settings } = input;
    return ok({
      key,
      description: "Stock",
      deploymentDefault: false,
      stored: { ...settings, version: 1 },
    });
  },
};
const { app } = createApp({
  clock,
  guard: guardFor(actor("a1", "admin", "*"), actor("b1", "bartender", [])),
  modules: { settings: { featureFlags: flags } },
});

describe("GET /api/v1/feature-flags/effective", () => {
  it("answers the caller's flags", async () => {
    const res = await app.request("/api/v1/feature-flags/effective", {
      headers: signedInAs("b1"),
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

describe("PUT /api/v1/feature-flags/{key}", () => {
  const input: UpdateFeatureFlag = {
    enabled: true,
    defaultValue: false,
    startsAt: null,
    endsAt: null,
    targets: [{ targetType: "role", subjectId: "bartender", value: true }],
    version: null,
  };
  const put = (id: string, body: unknown, key = "stock") =>
    app.request(`/api/v1/feature-flags/${key}`, {
      method: "PUT",
      headers: { ...signedInAs(id), "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("saves for admin and answers the stored flag", async () => {
    const res = await put("a1", input);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ data: { key: "stock", stored: { version: 1 } } });
    expect(updates).toEqual([["a1", "stock"]]);
  });

  it("refuses everyone else before reading the body", async () => {
    expect((await put("b1", { nonsense: true })).status).toBe(403);
    expect(updates).toEqual([]);
  });

  it("names the fields that are wrong", async () => {
    const res = await put("a1", {
      ...input,
      startsAt: "2027-01-02T00:00:00Z",
      endsAt: "2027-01-01T00:00:00Z",
      targets: [...input.targets, ...input.targets],
    });
    expect(res.status).toBe(422);
    const { error } = (await res.json()) as { error: { details: { fields: { field: string }[] } } };
    expect(error.details.fields.map(({ field }) => field)).toEqual([
      "endsAt",
      "targets.1.subjectId",
    ]);
    expect((await put("a1", input, "nope")).status).toBe(422);
    expect(updates).toEqual([]);
  });

  it("answers 409 when someone else saved first", async () => {
    const res = await put("a1", { ...input, version: 9 });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "record_changed" } });
  });
});
