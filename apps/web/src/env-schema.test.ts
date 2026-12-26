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
