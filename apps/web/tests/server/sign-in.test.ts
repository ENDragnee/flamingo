import { SYSTEM_ROLE_KEYS, type SystemRoleKey } from "@waldo/capabilities";
import { afterAll, describe, expect, it, vi } from "vitest";
import { landingPath } from "@/features/sign-in/view-models/sign-in";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { requireStaff } from "@/server/staff";
import { firstScreen } from "@/shared/staff-navigation";
import { createStaff, get, PASSWORD, signIn, visitAs } from "./helpers";

/**
 * The staff-access sign-in scenarios (FEATURE-0102, tasks 2.3 and 2.4)
 * through the mounted `/api` route with Flamingo's own settings.
 * `@waldo/auth` tests the package's behaviour with its own.
 */
const TWELVE_HOURS = 12 * 60 * 60 * 1000;

afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

describe("correct credentials", () => {
  const firstScreens: Record<SystemRoleKey, string> = {
    admin: "/admin/staff",
    waiter: "/floor",
    cashier: "/cashier",
    kitchen: "/station/kitchen",
    bartender: "/station/bar",
    front_desk: "/rooms",
    housekeeping: "/housekeeping",
  };

  it.each(SYSTEM_ROLE_KEYS)(
    "sets the session cookie and leads to the first screen: %s",
    async (role) => {
      await createStaff(role);
      const { status, text, setCookie, cookie } = await signIn(`${role}@example.et`);

      expect(status).toBe(200);
      expect(setCookie).toMatch(/session_token=[^;]+/);
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Lax/i);
      expect(landingPath(JSON.parse(text).user)).toBe("/start");
      visitAs(cookie);
      expect(firstScreen((await requireStaff()).screens)).toBe(firstScreens[role]);
    },
  );

  it("sends an account with a temporary password to change it", async () => {
    const { id } = await createStaff("waiter", "temporary@example.et");
    await db.user.update({ where: { id }, data: { mustChangePassword: true } });
    const { text } = await signIn("temporary@example.et");
    expect(landingPath(JSON.parse(text).user)).toBe("/change-password");
  });
});

describe("refused sign-ins", () => {
  it("answers a deactivated account exactly like a wrong password, with no cookie", async () => {
    const { id } = await createStaff("waiter", "left@example.et");
    const wrong = await signIn("left@example.et", "not-the-password");
    await db.user.update({ where: { id }, data: { banned: true } });
    const deactivated = await signIn("left@example.et");

    expect(wrong.status).toBe(401);
    expect(deactivated).toEqual(wrong);
    expect(deactivated.setCookie).toBe("");
  });

  it("records the email of a failed sign-in, and never the password", async () => {
    await signIn("nobody@example.et", "typed-by-mistake");
    const entry = await vi.waitFor(() =>
      db.auditEntry.findFirstOrThrow({
        where: { actorLabel: "nobody@example.et" },
        omit: { id: true },
      }),
    );
    expect(entry.action).toBe("auth.sign-in-failed");
    expect(JSON.stringify(entry)).not.toContain("typed-by-mistake");
  });
});

describe("password storage", () => {
  it("never puts a password or hash in a response, to staff or to admin", async () => {
    await createStaff("admin", "owner@example.et");
    const waiter = await createStaff("waiter", "ada@example.et");
    const { password: hash } = await db.account.findFirstOrThrow({ where: { userId: waiter.id } });
    const own = await signIn("ada@example.et");
    const admin = await signIn("owner@example.et");

    const session = await get("/api/auth/get-session", own.cookie);
    // The staff list has its own test (4.2); Better Auth's is not served, even to admin.
    const staffList = await get("/api/auth/admin/list-users", admin.cookie);
    expect(staffList.status).toBe(404);

    for (const text of [own.text, admin.text, await session.text(), await staffList.text()]) {
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toContain(hash);
      expect(text).not.toMatch(/"password"/);
    }
  });
});

describe("session expiry", () => {
  it("refuses a session once 12 hours have passed, however recently it was used", async () => {
    const { id: userId } = await createStaff("waiter", "late@example.et");
    const { cookie } = await signIn("late@example.et");
    const session = await db.session.findFirstOrThrow({ where: { userId } });
    expect(session.expiresAt.getTime() - session.createdAt.getTime()).toBeCloseTo(TWELVE_HOURS, -4);

    const effective = () => get("/api/v1/feature-flags/effective", cookie);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(session.createdAt.getTime() + TWELVE_HOURS - 60_000);
      expect((await effective()).status).toBe(200);
      vi.setSystemTime(session.createdAt.getTime() + TWELVE_HOURS + 60_000);
      expect((await effective()).status).toBe(401);
    } finally {
      vi.useRealTimers();
    }
  });
});
