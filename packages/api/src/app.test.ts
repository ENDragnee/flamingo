import { fixedClock } from "@waldo/shared";
import { describe, expect, it } from "vitest";
import { createApp, openApiDocument } from "./app";

const { app } = createApp({ clock: fixedClock("2026-12-15T08:00:00Z") });

describe("GET /api/v1/health", () => {
  it("answers { data } with the server time", async () => {
    const res = await app.request("/api/v1/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: { status: "ok", time: "2026-12-15T08:00:00.000Z" },
    });
  });
});

describe("errors", () => {
  it("answers an unknown endpoint with a not_found error body", async () => {
    const res = await app.request("/api/v1/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: "not_found", message: "No such endpoint" },
    });
  });
});

describe("openApiDocument", () => {
  it("describes the health operation and shared schemas", () => {
    const doc = openApiDocument({ title: "Test API", version: "0.0.0" });
    expect(doc.info.title).toBe("Test API");
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.paths?.["/health"]?.get?.operationId).toBe("getHealth");
    expect(Object.keys(doc.components?.schemas ?? {})).toEqual(
      expect.arrayContaining(["ErrorBody", "Health"]),
    );
  });
});
