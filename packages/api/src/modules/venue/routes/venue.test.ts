import type { DiningTableView, SectionView } from "@waldo/contracts";
import { err, fixedClock, ok } from "@waldo/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../../../app";
import type { ApiModules } from "../../../deps";
import { actor, guardFor, signedInAs } from "../../../testing";

const SECTION_ID = "01a2b27b-d1c1-76b7-afe7-1e3dbf637610";
const section: SectionView = { id: SECTION_ID, name: "VIP", sortOrder: 0, version: 0 };
const table: DiningTableView = {
  id: "01a2b27b-d1c1-76b7-afe7-1e3dbf637611",
  label: "V1",
  sectionId: SECTION_ID,
  seats: 4,
  waiter: null,
  removable: true,
  version: 0,
};
const calls: unknown[] = [];

const venue: NonNullable<ApiModules["venue"]> = {
  listSections: async () => [section],
  addSection: async (_by, input) => ok({ ...section, name: input.name }),
  renameSection: async (_by, id, input) => ok({ ...section, id, name: input.name }),
  reorderSections: async () => ok([section]),
  removeSection: async () =>
    err({
      code: "conflict",
      message: "This section still has tables. Move or remove its tables first",
    }),
  listTables: async () => [table],
  createTable: async (_by, input) => {
    calls.push(input);
    return input.label === "V1"
      ? err({ code: "conflict", message: "Table label already exists" })
      : ok({ ...table, ...input });
  },
  updateTable: async (_by, id, input) => ok({ ...table, id, ...input }),
  removeTable: async (_by, id) => ok({ ...table, id }),
  assignWaiter: async (_by, id, input) =>
    input.waiterId === null
      ? ok({ ...table, id })
      : err({
          code: "validation",
          message: "Some fields are not valid",
          fields: [{ field: "waiterId", messages: ["Choose an active waiter"] }],
        }),
  shareEvenly: async () =>
    err({ code: "conflict", message: "There are no active waiters to share the tables between" }),
};
const guard = guardFor(actor("a1", "admin", "*"), actor("w1", "waiter", []));
const { app } = createApp({ clock: fixedClock("2026-12-26T08:00:00Z"), guard, modules: { venue } });

const send = (method: string, path: string, id: string, body?: unknown) =>
  app.request(path, {
    method,
    headers: { ...signedInAs(id), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

describe("venue routes", () => {
  it("lists sections and tables for admin", async () => {
    expect(await (await send("GET", "/api/v1/venue/sections", "a1")).json()).toEqual({
      data: [section],
    });
    expect(await (await send("GET", "/api/v1/venue/tables", "a1")).json()).toEqual({
      data: [table],
    });
  });

  it("refuses staff without venue.table.manage", async () => {
    expect((await send("GET", "/api/v1/venue/tables", "w1")).status).toBe(403);
    expect((await send("POST", "/api/v1/venue/sections", "w1", { name: "Bar" })).status).toBe(403);
  });

  it("answers a domain refusal with its code", async () => {
    const duplicate = await send("POST", "/api/v1/venue/tables", "a1", {
      label: "V1",
      sectionId: SECTION_ID,
      seats: 2,
    });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toEqual({
      error: { code: "conflict", message: "Table label already exists" },
    });
    expect((await send("DELETE", `/api/v1/venue/sections/${SECTION_ID}`, "a1")).status).toBe(409);
  });

  it("refuses zero seats, a section id that is not a UUID and a blank label before the use case", async () => {
    calls.length = 0;
    for (const body of [
      { label: "V2", sectionId: SECTION_ID, seats: 0 },
      { label: "V2", sectionId: "vip", seats: 2 },
      { label: " ", sectionId: SECTION_ID, seats: 2 },
    ]) {
      expect((await send("POST", "/api/v1/venue/tables", "a1", body)).status).toBe(422);
    }
    expect(calls).toEqual([]);
  });

  it("creates a table, answering 201", async () => {
    const response = await send("POST", "/api/v1/venue/tables", "a1", {
      label: "V2",
      sectionId: SECTION_ID,
      seats: 2,
    });
    expect(response.status).toBe(201);
  });

  it("assigns and shares only with venue.table.assign", async () => {
    const path = `/api/v1/venue/tables/${table.id}/waiter`;
    expect((await send("PUT", path, "w1", { waiterId: null, version: 0 })).status).toBe(403);
    expect((await send("PUT", path, "a1", { waiterId: null, version: 0 })).status).toBe(200);
    const refused = await send("PUT", path, "a1", { waiterId: SECTION_ID, version: 0 });
    expect(refused.status).toBe(422);
    expect((await send("PUT", path, "a1", { waiterId: "w1", version: 0 })).status).toBe(422);

    expect((await send("POST", "/api/v1/venue/tables/share-evenly", "w1")).status).toBe(403);
    const none = await send("POST", "/api/v1/venue/tables/share-evenly", "a1");
    expect(none.status).toBe(409);
  });

  it("answers unavailable when venue is not configured", async () => {
    const bare = createApp({ clock: fixedClock("2026-12-26T08:00:00Z"), guard }).app;
    const response = await bare.request("/api/v1/venue/sections", { headers: signedInAs("a1") });
    expect(response.status).toBe(503);
  });
});
