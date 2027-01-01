import type { SystemRoleKey } from "@waldo/capabilities";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { config, proxy } from "@/proxy";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import {
  getStaff,
  requireBillScreen,
  requirePermission,
  requireScreen,
  requireStaff,
} from "@/server/staff";
import { OPTIONAL_SCREENS, STAFF_SCREENS } from "@/shared/staff-navigation";
import { auditEntries, ORIGIN, putFlag, signedInStaff, visitAs } from "./helpers";

afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

/** Where a page call redirected to. Next signals a redirect by throwing. */
async function redirectOf(call: Promise<unknown>): Promise<string> {
  const error = await call.then(
    () => {
      throw new Error("did not redirect");
    },
    (reason: { digest?: string }) => reason,
  );
  if (!error.digest?.startsWith("NEXT_REDIRECT")) throw error;
  return error.digest.split(";")[2]!;
}

describe("the Data Access Layer (EPIC-01/D3)", () => {
  it("redirects to /sign-in without a session", async () => {
    visitAs("");
    expect(await getStaff()).toBeNull();
    expect(await redirectOf(requireStaff())).toBe("/sign-in");
    expect(await redirectOf(requirePermission("staff.audit.view"))).toBe("/sign-in");
  });

  it("lists the screens a role opens: kitchen staff see only the kitchen", async () => {
    visitAs((await signedInStaff("kitchen")).cookie);
    expect(await requireStaff()).toMatchObject({
      role: "kitchen",
      roleName: "Kitchen",
      screens: ["/station/kitchen"],
    });
  });

  it("says who opens tabs and who attends calls (EPIC-03/D1)", async () => {
    const may = async (role: SystemRoleKey) => {
      visitAs((await signedInStaff(role, `${role}-may@test.example`)).cookie);
      const { opensTabs, attendsCalls } = await requireStaff();
      return { opensTabs, attendsCalls };
    };
    expect(await may("waiter")).toEqual({ opensTabs: true, attendsCalls: true });
    expect(await may("bartender")).toEqual({ opensTabs: true, attendsCalls: false });
    expect(await may("kitchen")).toEqual({ opensTabs: false, attendsCalls: false });
    expect(await may("cashier")).toEqual({ opensTabs: false, attendsCalls: false });
  });

  it("says who takes payment on every open bill (EPIC-04/D1)", async () => {
    for (const role of ["cashier", "waiter"] as const) {
      visitAs((await signedInStaff(role, `${role}-pays@test.example`)).cookie);
      expect((await requireStaff()).paysOpenBills).toBe(role === "cashier");
    }
  });

  it("says who sees a guest's folio (EPIC-06/D22)", async () => {
    for (const role of ["front_desk", "waiter"] as const) {
      visitAs((await signedInStaff(role, `${role}-folio@test.example`)).cookie);
      expect((await requireStaff()).managesFolios).toBe(role === "front_desk");
    }
  });

  it("says who closes the business day (EPIC-04/D1)", async () => {
    for (const role of ["cashier", "waiter"] as const) {
      visitAs((await signedInStaff(role, `${role}-closes-day@test.example`)).cookie);
      expect((await requireStaff()).closesDay).toBe(role === "cashier");
    }
  });

  it("says who closes reservations and who seats them (EPIC-05/D12)", async () => {
    for (const role of ["front_desk", "waiter", "cashier"] as const) {
      visitAs((await signedInStaff(role, `${role}-reserves@test.example`)).cookie);
      expect(await requireStaff()).toMatchObject({
        booksReservations: role !== "cashier",
        seatsReservations: role !== "cashier",
      });
    }
  });

  it("says who reads the list of tables, which front desk can't yet (EPIC-03/D8)", async () => {
    for (const role of ["front_desk", "waiter", "admin"] as const) {
      visitAs((await signedInStaff(role, `${role}-tables@test.example`)).cookie);
      expect((await requireStaff()).seesTables).toBe(role !== "front_desk");
    }
  });

  it("refuses a missing permission, and records it", async () => {
    const waiter = await signedInStaff("waiter");
    visitAs(waiter.cookie);
    await expect(requirePermission("service.bill.open")).resolves.toMatchObject({ id: waiter.id });
    await expect(requirePermission("staff.audit.view")).rejects.toMatchObject({
      status: 403,
      decision: { reason: "not-granted" },
    });
    await vi.waitFor(async () =>
      expect(await auditEntries("auth.denied", waiter.id)).toHaveLength(1),
    );
  });

  it("sends a typed URL to the person's own first screen", async () => {
    visitAs((await signedInStaff("cashier")).cookie);
    await expect(requireScreen("/cashier")).resolves.toBeUndefined();
    expect(await redirectOf(requireScreen("/admin/staff"))).toBe("/cashier");
  });

  it("opens /stock to either station and admin, with nothing recorded as refused, and to nobody while it is off (EPIC-09/D10)", async () => {
    const boss = await signedInStaff("admin", "admin-stock@test.example");
    const setStock = async (defaultValue: boolean, version: number | null) =>
      expect((await putFlag("stock", { defaultValue, version }, boss.cookie)).status).toBe(200);
    const staff = {
      bartender: await signedInStaff("bartender", "bartender-stock@test.example"),
      kitchen: await signedInStaff("kitchen", "kitchen-stock@test.example"),
      admin: boss,
      waiter: await signedInStaff("waiter", "waiter-stock@test.example"),
    };
    const refusals = async (id: string) => {
      await audit.flush();
      return (await auditEntries("auth.denied", id)).map(({ metadata }) => metadata);
    };

    const stations = { bartender: ["bar"], kitchen: ["kitchen"], admin: ["bar", "kitchen"] };
    await setStock(true, null);
    try {
      for (const role of ["bartender", "kitchen", "admin"] as const) {
        visitAs(staff[role].cookie);
        await expect(requireScreen("/stock")).resolves.toBeUndefined();
        const { screens, stockStations, ...person } = await requireStaff();
        expect(screens).toContain("/stock");
        expect(stockStations).toEqual(stations[role]);
        const isAdmin = role === "admin";
        expect(person).toMatchObject({
          wasteStations: stations[role],
          receivesStock: isAdmin,
          countsStock: isAdmin,
          managesStock: isAdmin,
        });
        expect(await refusals(staff[role].id)).toEqual([]);
      }
      visitAs(staff.waiter.cookie);
      expect(await redirectOf(requireScreen("/stock"))).toBe("/floor");
      expect(await refusals(staff.waiter.id)).toMatchObject([
        { permission: "stock.item.view", reason: "not-granted" },
      ]);
      visitAs("");
      expect(await redirectOf(requireScreen("/stock"))).toBe("/sign-in");
    } finally {
      await setStock(false, 0);
    }

    const own = { bartender: "/station/bar", kitchen: "/station/kitchen", admin: "/admin/today" };
    for (const role of ["bartender", "kitchen", "admin"] as const) {
      visitAs(staff[role].cookie);
      expect(await redirectOf(requireScreen("/stock"))).toBe(own[role]);
      const { screens, ...person } = await requireStaff();
      expect(person).toMatchObject({
        stockStations: [],
        wasteStations: [],
        receivesStock: false,
        countsStock: false,
        managesStock: false,
      });
      expect(screens).not.toContain("/stock");
      expect(await refusals(staff[role].id)).toMatchObject([{ reason: "module-off" }]);
    }
  });

  it("opens a bill to waiters and bartenders, with nothing recorded as refused", async () => {
    for (const role of ["waiter", "bartender"] as const) {
      const { id, cookie } = await signedInStaff(role, `${role}-bill@test.example`);
      visitAs(cookie);
      expect(await requireBillScreen()).toMatchObject({
        id,
        takesPayment: "own",
        approvesDiscounts: false,
        voidsBills: false,
        screens: expect.arrayContaining([role === "waiter" ? "/floor" : "/station/bar"]),
      });
      await audit.flush();
      expect(await auditEntries("auth.denied", id)).toHaveLength(0);
    }
  });

  it("lets admin take payment on any bill, decide on its discounts and void it", async () => {
    visitAs((await signedInStaff("admin", "admin-bill@test.example")).cookie);
    expect(await requireBillScreen()).toMatchObject({
      takesPayment: "any",
      approvesDiscounts: true,
      voidsBills: true,
    });
  });

  it("keeps everyone else from a bill, on their own first screen", async () => {
    visitAs("");
    expect(await redirectOf(requireBillScreen())).toBe("/sign-in");
    visitAs((await signedInStaff("kitchen", "kitchen-bill@test.example")).cookie);
    expect(await redirectOf(requireBillScreen())).toBe("/station/kitchen");
  });

  it("sends a temporary password to /change-password", async () => {
    const { id, cookie } = await signedInStaff("housekeeping");
    await db.user.update({ where: { id }, data: { mustChangePassword: true } });
    visitAs(cookie);
    expect(await redirectOf(requireStaff())).toBe("/change-password");
    expect(await redirectOf(requireScreen("/housekeeping"))).toBe("/change-password");
  });
});

describe("proxy", () => {
  const visit = (path: string, cookie = "") =>
    proxy(new NextRequest(`${ORIGIN}${path}`, { headers: { cookie } }));
  const runsOn = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });

  it("sends a signed-out visit to a staff screen to /sign-in", () => {
    const response = visit("/admin");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/sign-in`);
  });

  it("lets a request with a session cookie through, in either cookie form", () => {
    for (const prefix of ["", "__Secure-"]) {
      const response = visit("/admin", `${prefix}better-auth.session_token=anything`);
      expect(response.headers.get("location")).toBeNull();
    }
  });

  it("covers every staff screen, and never sign-in, the home page or the API", () => {
    const screens = [...STAFF_SCREENS, ...OPTIONAL_SCREENS].map((screen) => screen.path);
    const staff = ["/admin", "/start", ...screens];
    const open = ["/", "/sign-in", "/api/v1/health", "/api/auth/sign-in/email"];
    expect([...staff, ...open].filter(runsOn)).toEqual(staff);
  });
});
