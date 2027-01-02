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
 * The `lounge` flag end to end (FEATURE-0505 task 5.4; lounge-reservations
 * spec "Lounge off"; EPIC-05/D12): while it is off every lounge permission
 * is refused with `module-off`, every lounge route answers 403, and the
 * `lounge` topic is not granted. Switched back on, all of it returns.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "off-boss@example.et");
const desk = await signedInStaff("front_desk", "off-desk@example.et");
const waiter = await signedInStaff("waiter", "off-waiter@example.et");
const people = [admin, desk, waiter];

/** Every operation the API tags `lounge`, as the OpenAPI document lists them. */
const operations = Object.entries(
  openApiDocument({ title: "Flamingo", version: "test" }).paths ?? {},
).flatMap(([path, item]) =>
  (["get", "post", "put", "patch", "delete"] as const)
    .filter((method) => item?.[method]?.tags?.includes("lounge"))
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

const loungePermissions = PERMISSIONS.map(({ key }) => key).filter((key) =>
  key.startsWith("lounge."),
) as PermissionKey[];
const reasonOf = (headers: Headers, permission: PermissionKey) =>
  guard.authorize(headers, permission).then(
    () => "allowed",
    (error: { decision?: { reason?: string } }) => error.decision?.reason,
  );
const topicsOf = async (cookie: string) => {
  const response = await get("/api/realtime/token", cookie);
  expect(response.status).toBe(200);
  const { capability } = (await response.json()) as { capability: string };
  return Object.keys(JSON.parse(capability) as Record<string, string[]>);
};

describe("Lounge off", () => {
  it("lists the lounge routes this build has", () => {
    // FEATURE-0505's two and the forms' two; booking, seating and ending add theirs (EPIC-05/D1).
    expect(operations).toEqual(
      expect.arrayContaining([
        { method: "get", path: "/reservations/places" },
        { method: "get", path: "/reservations/waiters" },
        { method: "get", path: "/reservations" },
        { method: "get", path: "/reservations/upcoming" },
      ]),
    );
  });

  it("answers the lounge routes while the flag is on", async () => {
    for (const { cookie } of people) {
      expect((await call("GET", "/api/v1/reservations", cookie)).status).toBe(200);
      expect((await call("GET", "/api/v1/reservations/upcoming", cookie)).status).toBe(200);
    }
    expect(await topicsOf(desk.cookie)).toContain("lounge");
    expect(await topicsOf(waiter.cookie)).toContain("lounge");
  });

  it("refuses every lounge permission and route, and grants no lounge topic, while it is off", async () => {
    expect((await putFlag("lounge", { defaultValue: false }, admin.cookie)).status).toBe(200);

    for (const { headers } of people) {
      for (const permission of loungePermissions) {
        expect(await reasonOf(headers, permission)).toBe("module-off");
      }
    }
    for (const operation of operations) {
      for (const { cookie } of people) {
        const response = await send(operation, cookie);
        expect({ ...operation, status: response.status }).toEqual({ ...operation, status: 403 });
        expect((await errorOf(response)).code).toBe("forbidden");
      }
    }
    expect(await topicsOf(desk.cookie)).not.toContain("lounge");
    expect(await topicsOf(waiter.cookie)).not.toContain("lounge");
    // The rest of front desk's and the waiter's work goes on.
    expect(await topicsOf(desk.cookie)).toContain("frontdesk");
    expect(await topicsOf(waiter.cookie)).toContain("floor");
    expect((await call("GET", "/api/v1/floor", waiter.cookie)).status).toBe(200);
  });

  it("answers again once it is back on", async () => {
    expect((await putFlag("lounge", { defaultValue: true, version: 0 }, admin.cookie)).status).toBe(
      200,
    );
    for (const { headers } of people) {
      expect(await reasonOf(headers, "lounge.reservation.view")).toBe("allowed");
    }
    expect((await call("GET", "/api/v1/reservations", desk.cookie)).status).toBe(200);
    expect(await topicsOf(desk.cookie)).toContain("lounge");
  });
});
