import { withTx } from "@waldo/db";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/[[...route]]/route";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { createStaff, ORIGIN } from "./helpers";
import { data } from "./venue-helpers";

/**
 * The daily cleanup job (task 9.2; EPIC-03 design, "Risks"; ARCH-006 §6)
 * through the mounted `/api/cron/cleanup` route, against a real database.
 * `CRON_SECRET` is set in `setup.ts`.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const NOW = new Date("2026-12-26T03:00:00Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);
const runCleanup = (authorization = `Bearer ${process.env.CRON_SECRET}`) =>
  GET(new Request(`${ORIGIN}/api/cron/cleanup`, { headers: { authorization } }));

const waiter = await createStaff("waiter", "cleanup-waiter@example.et");

async function notification(title: string, createdAt: Date, dismissedAt: Date | null) {
  return db.notification.create({
    data: { recipientId: waiter.id, kind: "ticket_ready", title, createdAt, dismissedAt },
    select: { id: true },
  });
}
const exists = async (id: string) => (await db.notification.count({ where: { id } })) === 1;

describe("GET /api/cron/cleanup", () => {
  it("removes a notification dismissed 8 days ago, and keeps an undismissed one", async () => {
    vi.spyOn(clock, "now").mockReturnValue(NOW);
    const old = await notification("dismissed 8 days ago", daysAgo(9), daysAgo(8));
    const recent = await notification("dismissed 6 days ago", daysAgo(9), daysAgo(6));
    const open = await notification("never dismissed", daysAgo(30), null);
    await db.idempotencyKey.createMany({
      data: [
        {
          callerId: waiter.id,
          key: "expired",
          fingerprint: "f",
          createdAt: daysAgo(2),
          expiresAt: daysAgo(1),
        },
        {
          callerId: waiter.id,
          key: "live",
          fingerprint: "f",
          createdAt: NOW,
          expiresAt: daysAgo(-1),
        },
      ],
    });

    const response = await runCleanup();
    expect(response.status).toBe(200);
    expect(await data(response)).toEqual({ ran: true, notifications: 1, idempotencyKeys: 1 });
    expect(await exists(old.id)).toBe(false);
    expect(await exists(recent.id)).toBe(true);
    expect(await exists(open.id)).toBe(true);
    expect(
      (
        await db.idempotencyKey.findMany({ where: { callerId: waiter.id }, select: { key: true } })
      ).map(({ key }) => key),
    ).toEqual(["live"]);

    // A second run finds nothing more to do.
    expect(await data(await runCleanup())).toEqual({
      ran: true,
      notifications: 0,
      idempotencyKeys: 0,
    });
  });

  it("does nothing while another run holds the lock", async () => {
    vi.spyOn(clock, "now").mockReturnValue(NOW);
    const old = await notification("dismissed long ago", daysAgo(20), daysAgo(10));
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => (locked = resolve));
    const holder = withTx(db, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('flamingo:cron:cleanup'))`;
      locked();
      await held;
    });
    await lockTaken;

    const response = await runCleanup();
    release();
    await holder;
    expect(await data(response)).toEqual({ ran: false });
    expect(await exists(old.id)).toBe(true);
  });

  it("refuses a wrong secret with 401 and deletes nothing", async () => {
    const old = await notification("dismissed, wrong secret", daysAgo(20), daysAgo(10));
    const response = await runCleanup("Bearer not-the-secret");
    expect(response.status).toBe(401);
    expect(await exists(old.id)).toBe(true);
  });
});
