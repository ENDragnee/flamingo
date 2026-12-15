import { describe, expect, it } from "vitest";
import { RedisKeyError } from "../client/errors";
import { createKeyBuilder } from "./keys";

const keys = createKeyBuilder({ prefix: "cdr", environment: "test" });

describe("createKeyBuilder", () => {
  it("prefixes product and environment onto every key", () => {
    expect(keys.key("cache", "discovery", "v3")).toBe("cdr:test:cache:discovery:v3");
  });

  it("renders an organization as a cluster hash tag", () => {
    expect(keys.key("session", keys.org("org_1"), "tok")).toBe("cdr:test:session:{org:org_1}:tok");
  });

  it("refuses a namespace that is not registered", () => {
    // @ts-expect-error — the point of the closed set
    expect(() => keys.key("made-up", "x")).toThrow(RedisKeyError);
  });

  it("refuses a namespace with no suffix", () => {
    expect(() => keys.key("cache")).toThrow(RedisKeyError);
  });

  it.each([" ", "a b", "a\nb", "", "a{b}"])("refuses %j as a segment", (segment) => {
    expect(() => keys.key("cache", segment)).toThrow(RedisKeyError);
  });

  it("refuses a key long enough to be a bug", () => {
    expect(() => keys.key("cache", "x".repeat(600))).toThrow(RedisKeyError);
  });

  it("reports the namespace, which is what telemetry may carry", () => {
    expect(keys.namespaceOf(keys.key("ratelimit", "ip", "1.2.3.4"))).toBe("ratelimit");
    expect(keys.namespaceOf("someone-elses-key")).toBe("unknown");
  });

  it("keeps a tag set inside the cache namespace", () => {
    expect(keys.tagSet("org_1")).toBe("cdr:test:cache:__tag:org_1");
  });
});
