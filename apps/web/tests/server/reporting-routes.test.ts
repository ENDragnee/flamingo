import { createApiHandler, openApiDocument } from "@waldo/api";
import type { PermissionKey } from "@waldo/capabilities";
import { afterAll, describe, expect, it } from "vitest";
import { platform } from "@/server/api/platform";
import { audit } from "@/server/audit";
import { guard } from "@/server/auth";
import { db } from "@/server/db";
import { ORIGIN, putFlag, signedInStaff } from "./helpers";
import { errorOf } from "./service-helpers";

/**
 * The route rule of EPIC-07/D2 (FEATURE-0701 task 1.5; reporting spec "Bad
 * query from someone not allowed"): every reporting route lists its
 * permission in `middleware`, so a caller without it gets 403 before the
 * query is read, and a group the app has not wired answers `unavailable`.
 *
 * The routes are read from the OpenAPI document, so every route a lane
 * adds under the `reports` or `audit` tag is checked here too. The API is
 * built with every reporting group left out, so this holds once the lanes
 * have wired theirs.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const api = createApiHandler({ ...platform, modules: { reporting: {} } });

const admin = await signedInStaff("admin", "reports-routes-boss@example.et");
const cashier = await signedInStaff("cashier", "reports-routes-cashier@example.et");
const waiter = await signedInStaff("waiter", "reports-routes-waiter@example.et");

const paths = openApiDocument({ title: "Flamingo", version: "test" }).paths ?? {};
/** Every operation tagged `reports` or `audit`, as the OpenAPI document lists them. */
const operations = Object.entries(paths).flatMap(([path, item]) =>
  (["get", "post", "put", "patch", "delete"] as const)
    .filter((method) => {
      const tags = item?.[method]?.tags ?? [];
      return tags.includes("reports") || tags.includes("audit");
    })
    .map((method) => ({ method, path })),
);
/** Whether the operation reads a query or a path parameter. */
const takesInput = ({ method, path }: (typeof operations)[number]) =>
  (paths[path]?.[method]?.parameters ?? []).length > 0;

/** A `{param}` filled with an id that is no entry's; a query that is valid, or "yesterday". */
const request = (
  { method, path }: (typeof operations)[number],
  cookie: string,
  query: "valid" | "bad",
) => {
  const concrete = path.replace(/\{[^}]+\}/g, query === "valid" ? "9999999" : "not-an-id");
  const search =
    query === "valid" ? "from=2026-12-01&to=2026-12-07" : "from=yesterday&to=2026-12-07";
  return api(
    new Request(`${ORIGIN}/api/v1${concrete}?${search}`, {
      method: method.toUpperCase(),
      headers: { origin: ORIGIN, cookie },
    }),
  );
};

const reasonOf = (headers: Headers, permission: PermissionKey) =>
  guard.authorize(headers, permission).then(
    () => "allowed",
    (error: { decision?: { reason?: string } }) => error.decision?.reason,
  );

describe("the reporting routes (D2)", () => {
  it("are the reports and the audit log, read only", () => {
    expect(operations).toEqual(
      expect.arrayContaining([
        { method: "get", path: "/reports/dashboard" },
        { method: "get", path: "/reports/revenue" },
        { method: "get", path: "/reports/revenue/export" },
        { method: "get", path: "/reports/tips" },
        { method: "get", path: "/reports/tips/export" },
        { method: "get", path: "/reports/exceptions" },
        { method: "get", path: "/reports/exceptions/export" },
        { method: "get", path: "/audit" },
        { method: "get", path: "/audit/actors" },
        { method: "get", path: "/audit/export" },
        { method: "get", path: "/audit/{id}" },
      ]),
    );
    // No write under `/audit` (spec "No editing"), and none under `/reports`.
    expect(operations.filter(({ method }) => method !== "get")).toEqual([]);
  });

  it("answers 403, not a validation error, to a cashier's bad query (Bad query from someone not allowed)", async () => {
    for (const operation of operations) {
      for (const { cookie } of [cashier, waiter]) {
        const response = await request(operation, cookie, "bad");
        expect({ ...operation, status: response.status }).toEqual({ ...operation, status: 403 });
        expect((await errorOf(response)).code).toBe("forbidden");
      }
    }
  });

  it("answers unavailable while the route's group is not wired", async () => {
    for (const operation of operations) {
      const response = await request(operation, admin.cookie, "valid");
      expect({ ...operation, status: response.status }).toEqual({ ...operation, status: 503 });
      expect((await errorOf(response)).code).toBe("unavailable");
    }
  });

  it("reads the query once the permission is held", async () => {
    expect(operations.filter(takesInput).length).toBeGreaterThanOrEqual(9);
    for (const operation of operations.filter(takesInput)) {
      const response = await request(operation, admin.cookie, "bad");
      const fields = (await errorOf(response)).details?.fields as { field: string }[] | undefined;
      const expected = operation.path.includes("{id}") ? "id" : "from";
      expect({ ...operation, status: response.status, field: fields?.[0]?.field }).toEqual({
        ...operation,
        status: 422,
        field: expected,
      });
    }
  });

  it("refuses the reports with module-off while reporting is off, and keeps the audit log", async () => {
    expect((await putFlag("reporting", { defaultValue: false }, admin.cookie)).status).toBe(200);
    expect(await reasonOf(admin.headers, "reporting.dashboard.view")).toBe("module-off");
    expect(await reasonOf(admin.headers, "reporting.report.view")).toBe("module-off");
    expect(await reasonOf(admin.headers, "staff.audit.view")).toBe("allowed");
    for (const operation of operations) {
      const response = await request(operation, admin.cookie, "valid");
      const status = operation.path.startsWith("/audit") ? 503 : 403;
      expect({ ...operation, status: response.status }).toEqual({ ...operation, status });
    }

    expect(
      (await putFlag("reporting", { defaultValue: true, version: 0 }, admin.cookie)).status,
    ).toBe(200);
    expect(await reasonOf(admin.headers, "reporting.report.view")).toBe("allowed");
  });
});
