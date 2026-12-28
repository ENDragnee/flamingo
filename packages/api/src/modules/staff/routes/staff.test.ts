import type { StaffMember } from "@waldo/contracts";
import { err, fixedClock, ok } from "@waldo/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../app";
import type { StaffAccountDeps } from "../deps";
import { actor, guardFor, signedInAs } from "../../../testing";

const member: StaffMember = {
  id: "s1",
  name: "Abebe",
  email: "abebe@example.et",
  role: { key: "waiter", name: "Waiter" },
  status: "active",
  mustChangePassword: true,
  version: 0,
};
const calls: unknown[] = [];
beforeEach(() => {
  calls.length = 0;
});

const staff: StaffAccountDeps = {
  list: async () => [member],
  create: async (by, input) => {
    calls.push(["create", by.id, input]);
    if (input.email === "taken@example.et") {
      return err({
        code: "conflict",
        message: "This email is already taken",
        fields: [{ field: "email", messages: ["This email is already taken"] }],
      });
    }
    return ok({ ...member, email: input.email });
  },
  update: async (_by, id, input) =>
    input.version === 9
      ? err({ code: "record_changed", message: "This record was already handled" })
      : ok({ ...member, id, name: input.name }),
  deactivate: async (_by, id) => ok({ ...member, id, status: "deactivated" }),
  reactivate: async (_by, id) => ok({ ...member, id }),
  resetPassword: async (_by, id) => ok({ ...member, id }),
};
const { app } = createApp({
  clock: fixedClock("2026-12-22T08:00:00Z"),
  guard: guardFor(actor("a1", "admin", "*"), actor("w1", "waiter", [])),
  modules: { staff: { staff } },
});

const send = (method: string, path: string, id: string, body?: unknown) =>
  app.request(path, {
    method,
    headers: { ...signedInAs(id), "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

describe("staff routes", () => {
  it("list for admin", async () => {
    const res = await send("GET", "/api/v1/staff", "a1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: [member] });
  });

  it("need a session, then staff.account.manage, before reading the body", async () => {
    expect((await app.request("/api/v1/staff")).status).toBe(401);
    expect((await send("POST", "/api/v1/staff", "w1", { nonsense: true })).status).toBe(403);
    for (const path of ["deactivate", "reactivate", "password-reset"]) {
      expect((await send("POST", `/api/v1/staff/s1/${path}`, "w1", {})).status).toBe(403);
    }
    expect(calls).toEqual([]);
  });

  it("create answers 201 with a lowercased email", async () => {
    const res = await send("POST", "/api/v1/staff", "a1", {
      name: " Sara ",
      email: "Sara@Example.et",
      role: "cashier",
      temporaryPassword: "temporary-pass",
    });
    expect(res.status).toBe(201);
    expect(calls).toEqual([
      [
        "create",
        "a1",
        {
          name: "Sara",
          email: "sara@example.et",
          role: "cashier",
          temporaryPassword: "temporary-pass",
        },
      ],
    ]);
  });

  it("flag a missing role before calling the use case", async () => {
    const res = await send("POST", "/api/v1/staff", "a1", {
      name: "Sara",
      email: "sara@example.et",
      temporaryPassword: "temporary-pass",
    });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({
      error: { code: "validation", details: { fields: [{ field: "role" }] } },
    });
    expect(calls).toEqual([]);
  });

  it("pass a use case's error through with its fields", async () => {
    const res = await send("POST", "/api/v1/staff", "a1", {
      name: "Copy",
      email: "taken@example.et",
      role: "waiter",
      temporaryPassword: "temporary-pass",
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: {
        code: "conflict",
        message: "This email is already taken",
        details: { fields: [{ field: "email", messages: ["This email is already taken"] }] },
      },
    });
    const stale = await send("PATCH", "/api/v1/staff/s1", "a1", {
      name: "x",
      role: "waiter",
      version: 9,
    });
    expect(stale.status).toBe(409);
  });

  it("deactivate answers the account as saved", async () => {
    const res = await send("POST", "/api/v1/staff/s1/deactivate", "a1");
    expect(await res.json()).toMatchObject({ data: { status: "deactivated" } });
  });

  it("answer unavailable when the app did not configure staff management", async () => {
    const { app: bare } = createApp({
      clock: fixedClock("2026-12-22T08:00:00Z"),
      guard: guardFor(actor("a1", "admin", "*")),
    });
    expect((await bare.request("/api/v1/staff", { headers: signedInAs("a1") })).status).toBe(503);
  });
});
