import { describe, expect, it } from "vitest";
import { z } from "zod";
import { dataEnvelope, ERROR_CODES, ERROR_STATUS, errorBodySchema, healthSchema } from "./index";

describe("error body", () => {
  it("has an HTTP status for every code", () => {
    for (const code of ERROR_CODES) expect(ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
  });

  it("rejects a code outside the list", () => {
    const body = { error: { code: "teapot", message: "no" } };
    expect(errorBodySchema.safeParse(body).success).toBe(false);
  });
});

describe("dataEnvelope", () => {
  it("wraps a payload in { data }", () => {
    const schema = dataEnvelope(healthSchema);
    const parsed = schema.parse({ data: { status: "ok", time: "2026-12-15T08:00:00Z" } });
    expect(parsed.data.status).toBe("ok");
    expect(z.toJSONSchema(schema)).toMatchObject({ required: ["data"] });
  });
});
