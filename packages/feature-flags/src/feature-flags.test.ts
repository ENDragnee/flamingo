import { OpenFeature as WebOpenFeature } from "@openfeature/web-sdk";
import { describe, expect, it, vi } from "vitest";
import {
  createDefinitionResolver,
  evaluateFeatureFlag,
  featureFlagKeySchema,
  type FeatureFlagDefinition,
} from "./index";
import { createFeatureFlagRuntime } from "./server";
import { EffectiveFlagsWebProvider } from "./web";

const now = new Date("2026-12-19T12:00:00Z");
const flag = (over: Partial<FeatureFlagDefinition> = {}): FeatureFlagDefinition => ({
  key: "stock",
  enabled: true,
  defaultValue: false,
  targets: [
    { targetType: "role", subjectId: "bartender", value: true },
    { targetType: "user", subjectId: "u-off", value: false },
  ],
  ...over,
});

describe("featureFlagKeySchema", () => {
  it("accepts dotted lowercase keys only", () => {
    expect(featureFlagKeySchema.safeParse("payments.mpesa").success).toBe(true);
    expect(featureFlagKeySchema.safeParse("Stock").success).toBe(false);
    expect(featureFlagKeySchema.safeParse("a..b").success).toBe(false);
  });
});

describe("evaluateFeatureFlag", () => {
  it("prefers the user target, then a role target, then the default", () => {
    expect(evaluateFeatureFlag(flag(), { userId: "u1", roles: ["bartender"] }, now)).toBe(true);
    expect(evaluateFeatureFlag(flag(), { userId: "u-off", roles: ["bartender"] }, now)).toBe(false);
    expect(evaluateFeatureFlag(flag(), { userId: "u1", roles: ["waiter"] }, now)).toBe(false);
    expect(evaluateFeatureFlag(flag({ defaultValue: true }), {}, now)).toBe(true);
  });

  it("answers the default when disabled or outside its window", () => {
    const bartender = { roles: ["bartender"] };
    expect(evaluateFeatureFlag(flag({ enabled: false }), bartender, now)).toBe(false);
    expect(
      evaluateFeatureFlag(flag({ startsAt: new Date("2026-12-20T00:00:00Z") }), bartender, now),
    ).toBe(false);
    expect(evaluateFeatureFlag(flag({ endsAt: now }), bartender, now)).toBe(false);
    expect(
      evaluateFeatureFlag(
        flag({ startsAt: now, endsAt: new Date("2027-01-01T00:00:00Z") }),
        bartender,
        now,
      ),
    ).toBe(true);
  });
});

describe("createDefinitionResolver", () => {
  it("evaluates a stored flag and falls back to the caller's default", async () => {
    const resolver = createDefinitionResolver({
      find: async (key) => (key === "stock" ? flag() : null),
      now: () => now,
    });
    expect(await resolver.isEnabled("stock", false, { roles: ["bartender"] })).toBe(true);
    expect(await resolver.isEnabled("unknown", true, {})).toBe(true);
  });
});

describe("createFeatureFlagRuntime", () => {
  it("answers through OpenFeature with the user's roles", async () => {
    const isEnabled = vi.fn(
      async (_key: string, _default: boolean, context: { roles?: readonly string[] }) =>
        (context.roles ?? []).includes("admin"),
    );
    const { client, ready } = createFeatureFlagRuntime({
      resolver: { isEnabled },
      domain: "test-server",
    });
    await ready;
    expect(await client.isEnabled("stock", false, { userId: "u1", roles: ["admin"] })).toBe(true);
    expect(await client.isEnabled("stock", false, { userId: "u2", roles: ["waiter"] })).toBe(false);
    expect(isEnabled).toHaveBeenCalledWith("stock", false, { userId: "u1", roles: ["admin"] });
  });
});

describe("EffectiveFlagsWebProvider", () => {
  it("answers from the loaded flags and reloads on refresh", async () => {
    let flags = [{ key: "stock", enabled: true }];
    const provider = new EffectiveFlagsWebProvider(async () => flags);
    await WebOpenFeature.setProviderAndWait("test-web", provider);
    const client = WebOpenFeature.getClient("test-web");
    expect(client.getBooleanValue("stock", false)).toBe(true);
    expect(client.getBooleanValue("unknown", true)).toBe(true);
    flags = [{ key: "stock", enabled: false }];
    await provider.refresh();
    expect(client.getBooleanValue("stock", true)).toBe(false);
  });
});
