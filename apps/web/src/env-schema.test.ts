import { describe, expect, it } from "vitest";
import { parseServerEnv } from "./env-schema";

/** The Redis settings (DEC-0037): off unless REDIS_ENABLED is true. */
const base = {
  DATABASE_URL: "postgresql://flamingo:flamingo@localhost:5435/flamingo",
  BETTER_AUTH_SECRET: "a-secret-that-is-at-least-32-characters-long",
  BETTER_AUTH_URL: "http://localhost:3000",
  REALTIME_DRIVER: "memory",
};

const problems = (runtimeEnv: Record<string, string>) => {
  try {
    parseServerEnv(runtimeEnv);
    return [];
  } catch (error) {
    return (error as { problems: { name: string }[] }).problems.map(({ name }) => name);
  }
};

describe("REDIS_ENABLED", () => {
  it("is off by default, and REDIS_URL is then ignored", () => {
    const env = parseServerEnv({ ...base, REDIS_URL: "redis://localhost:6379" });
    expect(env.REDIS_ENABLED).toBe(false);
    expect(env.REDIS_URL).toBeUndefined();
  });

  it("ignores a malformed REDIS_URL while off", () => {
    expect(problems({ ...base, REDIS_URL: "not a url" })).toEqual([]);
  });

  it("needs a redis:// or rediss:// REDIS_URL when on", () => {
    expect(problems({ ...base, REDIS_ENABLED: "true" })).toEqual(["REDIS_URL"]);
    expect(problems({ ...base, REDIS_ENABLED: "true", REDIS_URL: "http://localhost" })).toEqual([
      "REDIS_URL",
    ]);
    const env = parseServerEnv({
      ...base,
      REDIS_ENABLED: "true",
      REDIS_URL: "redis://localhost:6379/1",
    });
    expect(env).toMatchObject({ REDIS_ENABLED: true, REDIS_URL: "redis://localhost:6379/1" });
  });

  it("must be on for the redis-sse realtime driver", () => {
    const sse = { ...base, REALTIME_DRIVER: "redis-sse", REDIS_URL: "redis://localhost:6379" };
    expect(problems(sse)).toEqual(["REDIS_ENABLED"]);
    expect(problems({ ...sse, REDIS_ENABLED: "true" })).toEqual([]);
  });
});

/** The payment provider switches (EPIC-04/D12): off unless set, and then their keys are required. */
describe("payment providers", () => {
  it("are off by default, with the simulated provider on outside production", () => {
    const env = parseServerEnv(base);
    expect(env.CHAPA_ENABLED).toBe(false);
    expect(env.YAGOUTPAY_ENABLED).toBe(false);
    expect(env.PAYMENTS_SIMULATED_ENABLED).toBe(true);
    expect(parseServerEnv({ ...base, NODE_ENV: "production" }).PAYMENTS_SIMULATED_ENABLED).toBe(
      false,
    );
    expect(
      parseServerEnv({ ...base, NODE_ENV: "production", PAYMENTS_SIMULATED_ENABLED: "true" })
        .PAYMENTS_SIMULATED_ENABLED,
    ).toBe(true);
    expect(
      parseServerEnv({ ...base, PAYMENTS_SIMULATED_ENABLED: "false" }).PAYMENTS_SIMULATED_ENABLED,
    ).toBe(false);
  });

  it("refuse CHAPA_ENABLED=true without its keys at start-up", () => {
    expect(problems({ ...base, CHAPA_ENABLED: "true" })).toEqual([
      "CHAPA_SECRET_KEY",
      "CHAPA_WEBHOOK_SECRET",
    ]);
    expect(problems({ ...base, CHAPA_ENABLED: "true", CHAPA_SECRET_KEY: "k" })).toEqual([
      "CHAPA_WEBHOOK_SECRET",
    ]);
    expect(
      problems({
        ...base,
        CHAPA_ENABLED: "true",
        CHAPA_SECRET_KEY: "k",
        CHAPA_WEBHOOK_SECRET: "w",
      }),
    ).toEqual([]);
  });

  it("ignore the keys of a provider that is off", () => {
    expect(problems({ ...base, CHAPA_SECRET_KEY: "k", YAGOUTPAY_CLIENT_ID: "id" })).toEqual([]);
  });

  it("refuse YAGOUTPAY_ENABLED=true without its keys, its sandbox choice and an https URL", () => {
    expect(problems({ ...base, YAGOUTPAY_ENABLED: "true" })).toEqual([
      "YAGOUTPAY_CLIENT_ID",
      "YAGOUTPAY_CLIENT_SECRET",
      "YAGOUTPAY_WEBHOOK_SECRET",
      "YAGOUTPAY_SANDBOX",
      "BETTER_AUTH_URL",
    ]);
    expect(
      problems({
        ...base,
        BETTER_AUTH_URL: "https://flamingo.example.et",
        YAGOUTPAY_ENABLED: "true",
        YAGOUTPAY_CLIENT_ID: "id",
        YAGOUTPAY_CLIENT_SECRET: "secret",
        YAGOUTPAY_WEBHOOK_SECRET: "whsec",
        YAGOUTPAY_SANDBOX: "true",
      }),
    ).toEqual([]);
  });
});
