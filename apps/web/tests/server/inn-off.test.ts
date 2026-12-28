import { openApiDocument } from "@waldo/api";
import { PERMISSIONS, type PermissionKey } from "@waldo/capabilities";
import { newId } from "@waldo/shared";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { get, putFlag, signedInStaff } from "./helpers";
import { call, errorOf } from "./service-helpers";

/**
 * The `inn` flag end to end (FEATURE-0608 task 8.3; room-bookings spec "Inn
 * switched off", the server half; EPIC-06/D22): while it is off every inn
 * permission is refused with `module-off`, every inn route and charge to
 * room answer 403, and the `frontdesk` and `housekeeping` topics are not
 * granted. Switched back on, all of it returns. The routes are read from the
 * OpenAPI document, so each feature's are covered once it is merged.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "inn-off-boss@example.et");
const desk = await signedInStaff("front_desk", "inn-off-desk@example.et");
const housekeeper = await signedInStaff("housekeeping", "inn-off-hk@example.et");
const waiter = await signedInStaff("waiter", "inn-off-waiter@example.et");
const people = [admin, desk, housekeeper, waiter];

/** Every operation the API tags `inn`, and charge to room, as the OpenAPI document lists them. */
const operations = Object.entries(
  openApiDocument({ title: "Flamingo", version: "test" }).paths ?? {},
).flatMap(([path, item]) =>
  (["get", "post", "put", "patch", "delete"] as const)
    .filter((method) => item?.[method]?.tags?.includes("inn") || path.endsWith("/room-charge"))
    .filter((method) => item?.[method] !== undefined)
    .map((method) => ({ method, path })),
);
/** The path with every `{param}` filled with an id that names nothing. */
const concrete = (path: string) => `/api/v1${path.replace(/\{[^}]+\}/g, () => newId())}`;
const send = ({ method, path }: (typeof operations)[number], cookie: string) =>
  call(
    method.toUpperCase() as "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    concrete(path),
    cookie,
    method === "get" ? undefined : {},
    method === "get" ? undefined : newId(),
  );

const innPermissions = PERMISSIONS.map(({ key }) => key).filter((key) =>
  key.startsWith("inn."),
) as PermissionKey[];
const reasonOf = (headers: Headers, permission: PermissionKey) =>
  guard.authorize(headers, permission).then(
    () => "allowed",
    (error: { decision?: { reason?: string } }) => error.decision?.reason,
  );
const topicsOf = async (cookie: string) => {
  const response = await get("/api/realtime/token", cookie);
  if (response.status !== 200) return [];
  const { capability } = (await response.json()) as { capability: string };
  return Object.keys(JSON.parse(capability) as Record<string, string[]>);
};

describe("Inn switched off", () => {
  it("lists the inn routes this build has", () => {
    // FEATURE-0608's two; the other inn features add theirs (EPIC-06/D1).
    expect(operations).toEqual(
      expect.arrayContaining([
        { method: "get", path: "/inn/board" },
        { method: "get", path: "/inn/bookings" },
      ]),
    );
  });

  it("answers the board and grants the inn topics while the flag is on", async () => {
    expect((await call("GET", "/api/v1/inn/board", desk.cookie)).status).toBe(200);
    expect((await call("GET", "/api/v1/inn/bookings", desk.cookie)).status).toBe(200);
    expect(await topicsOf(desk.cookie)).toContain("frontdesk");
    expect(await topicsOf(housekeeper.cookie)).toContain("housekeeping");
    expect(await topicsOf(admin.cookie)).toEqual(
      expect.arrayContaining(["frontdesk", "housekeeping"]),
    );
  });

  it("refuses every inn permission and route, and grants no inn topic, while it is off", async () => {
    expect((await putFlag("inn", { defaultValue: false }, admin.cookie)).status).toBe(200);

    for (const { headers } of people) {
      for (const permission of innPermissions) {
        expect({ permission, reason: await reasonOf(headers, permission) }).toEqual({
          permission,
          reason: "module-off",
        });
      }
    }
    for (const operation of operations) {
      for (const { cookie } of people) {
        const response = await send(operation, cookie);
        expect({ ...operation, status: response.status }).toEqual({ ...operation, status: 403 });
        expect((await errorOf(response)).code).toBe("forbidden");
      }
    }
    for (const { cookie } of people) {
      const topics = await topicsOf(cookie);
      expect(topics).not.toContain("frontdesk");
      expect(topics).not.toContain("housekeeping");
    }
    // The rest of front desk's and the waiter's work goes on.
    expect(await topicsOf(desk.cookie)).toContain("lounge");
    expect(await topicsOf(waiter.cookie)).toContain("floor");
    expect((await call("GET", "/api/v1/reservations", desk.cookie)).status).toBe(200);
  });

  it("answers again once it is back on", async () => {
    expect((await putFlag("inn", { defaultValue: true, version: 0 }, admin.cookie)).status).toBe(
      200,
    );
    for (const { headers } of [admin, desk]) {
      expect(await reasonOf(headers, "inn.room.view")).toBe("allowed");
    }
    expect(await reasonOf(housekeeper.headers, "inn.room.clean")).toBe("allowed");
    expect(await reasonOf(waiter.headers, "inn.folio.charge")).toBe("allowed");
    expect((await call("GET", "/api/v1/inn/board", desk.cookie)).status).toBe(200);
    expect(await topicsOf(desk.cookie)).toContain("frontdesk");
    expect(await topicsOf(housekeeper.cookie)).toContain("housekeeping");
  });
});
