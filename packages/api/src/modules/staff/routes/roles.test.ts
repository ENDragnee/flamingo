import type { RoleView } from "@waldo/contracts";
import { err, fixedClock, ok } from "@waldo/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../../../app";
import type { RoleDeps } from "../deps";
import { actor, guardFor, signedInAs } from "../../../testing";

const role: RoleView = {
  key: "bar_lead",
  name: "Bar lead",
  system: false,
  grantsAll: false,
  staffCount: 0,
  permissions: [{ permission: "service.ticket.advance", scope: "bar", stale: false }],
  version: 0,
};
const roles: RoleDeps = {
  list: async () => [role],
  create: async (_by, input) => ok({ ...role, name: input.name }),
  update: async (_by, key, input) =>
    input.version === 9
      ? err({ code: "record_changed", message: "This record was already handled" })
      : ok({ ...role, key, name: input.name }),
  remove: async (_by, key) => ok({ ...role, key }),
};
const { app } = createApp({
  clock: fixedClock("2026-12-22T08:00:00Z"),
  guard: guardFor(actor("a1", "admin", "*"), actor("w1", "waiter", [])),
  modules: { staff: { roles } },
});

const send = (method: string, path: string, id: string, body?: unknown) =>
  app.request(path, {
    method,
    headers: { ...signedInAs(id), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

describe("roles routes", () => {
  it("lists, creates, edits and deletes for staff.role.manage", async () => {
    expect((await send("GET", "/api/v1/roles", "a1")).status).toBe(200);
    expect(
      (await send("POST", "/api/v1/roles", "a1", { name: "Bar lead", permissions: [] })).status,
    ).toBe(201);
    expect(
      (
        await send("PATCH", "/api/v1/roles/bar_lead", "a1", {
          name: "X",
          permissions: [],
          version: 0,
        })
      ).status,
    ).toBe(200);
    expect((await send("DELETE", "/api/v1/roles/bar_lead", "a1")).status).toBe(200);
  });

  it("refuses a caller without staff.role.manage before the use case runs", async () => {
    for (const [method, path] of [
      ["GET", "/api/v1/roles"],
      ["DELETE", "/api/v1/roles/bar_lead"],
    ] as const) {
      expect((await send(method, path, "w1")).status).toBe(403);
    }
  });

  it("checks the body's shape, and passes a use case's conflict on", async () => {
    expect((await send("POST", "/api/v1/roles", "a1", { permissions: [] })).status).toBe(422);
    const stale = await send("PATCH", "/api/v1/roles/bar_lead", "a1", {
      name: "X",
      permissions: [],
      version: 9,
    });
    expect(stale.status).toBe(409);
  });
});
