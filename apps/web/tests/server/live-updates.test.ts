import type { RealtimeEvent, RealtimeTopic, StaffMember } from "@waldo/contracts";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { createStaff, get, patch, post, signedInStaff } from "./helpers";

/**
 * Live updates (FEATURE-0106) through the mounted `/api` route, with
 * `REALTIME_DRIVER=memory`: every staff-management action signals open staff
 * lists (6.5), and the token endpoint grants only the caller's topics (6.2).
 * The two-browser check within 3 seconds is Playwright's, with 6.3.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const memory = realtime.memory!;
const admin = await signedInStaff("admin", "live-boss@example.et");
// A second active admin, so the lock-out rule never applies here.
await createStaff("admin", "live-deputy@example.et");

/** What a staff list listening on `staff` hears. */
const heard: [RealtimeTopic, RealtimeEvent][] = [];
memory.subscribe(["staff"], (topic, event) => heard.push([topic, event]));
beforeEach(() => {
  heard.length = 0;
});

const changed = (id: string) => [["staff", { type: "staff.changed", id }]];

async function addWaiter(email: string): Promise<StaffMember> {
  const response = await post(
    "/api/v1/staff",
    { name: "Abebe", email, role: "waiter", temporaryPassword: "temporary-passphrase" },
    admin.cookie,
  );
  expect(response.status).toBe(201);
  return ((await response.json()) as { data: StaffMember }).data;
}

describe("staff-management actions signal the staff topic", () => {
  it("on add", async () => {
    const created = await addWaiter("live-added@example.et");
    expect(heard).toEqual(changed(created.id));
  });

  it("and the changed account's own topic, so its open screens follow", async () => {
    const created = await addWaiter("live-own-topic@example.et");
    const own: RealtimeEvent[] = [];
    const stop = memory.subscribe([`user:${created.id}`], (_topic, event) => own.push(event));
    const response = await post(`/api/v1/staff/${created.id}/deactivate`, {}, admin.cookie);
    expect(response.status).toBe(200);
    await vi.waitFor(() => expect(own).toEqual([{ type: "staff.changed", id: created.id }]));
    stop();
  });

  it("on edit, deactivate, reactivate and password reset", async () => {
    const created = await addWaiter("live-edited@example.et");
    const actions = [
      () =>
        patch(
          `/api/v1/staff/${created.id}`,
          { name: "Abebe K.", role: "cashier", version: created.version },
          admin.cookie,
        ),
      () => post(`/api/v1/staff/${created.id}/deactivate`, {}, admin.cookie),
      () => post(`/api/v1/staff/${created.id}/reactivate`, {}, admin.cookie),
      () =>
        post(
          `/api/v1/staff/${created.id}/password-reset`,
          { temporaryPassword: "another-temporary-one" },
          admin.cookie,
        ),
    ];
    for (const action of actions) {
      heard.length = 0;
      expect((await action()).status).toBe(200);
      expect(heard).toEqual(changed(created.id));
    }
  });

  it("sends nothing for a refused or conflicting action, which changed nothing", async () => {
    const created = await addWaiter("live-refused@example.et");
    heard.length = 0;

    const stale = await patch(
      `/api/v1/staff/${created.id}`,
      { name: "Stale", role: "waiter", version: created.version + 5 },
      admin.cookie,
    );
    const ownAccount = await post(`/api/v1/staff/${admin.id}/deactivate`, {}, admin.cookie);
    const waiter = await signedInStaff("waiter", "live-nosy@example.et");
    const notAllowed = await post(`/api/v1/staff/${created.id}/deactivate`, {}, waiter.cookie);

    expect([stale.status, ownAccount.status, notAllowed.status]).toEqual([409, 403, 403]);
    expect(heard).toEqual([]);
  });

  it("is not heard on another area's topic", async () => {
    const cashierHeard: unknown[] = [];
    const stop = memory.subscribe(["cashier"], (...signal) => cashierHeard.push(signal));
    await addWaiter("live-elsewhere@example.et");
    stop();
    expect(cashierHeard).toEqual([]);
  });
});

describe("GET /api/realtime/token", () => {
  const capabilityOf = async (cookie: string) => {
    const response = await get("/api/realtime/token", cookie);
    expect(response.status).toBe(200);
    const { capability } = (await response.json()) as { capability: string };
    return JSON.parse(capability) as Record<string, string[]>;
  };

  it("gives a waiter a listen-only token without the cashier topic", async () => {
    const waiter = await signedInStaff("waiter", "live-waiter@example.et");
    // `lounge` through `lounge.reservation.view` (EPIC-05/D13).
    expect(await capabilityOf(waiter.cookie)).toEqual({
      floor: ["subscribe"],
      lounge: ["subscribe"],
      [`user:${waiter.id}`]: ["subscribe"],
    });
  });

  it("gives admin the staff topic, listen-only", async () => {
    const capability = await capabilityOf(admin.cookie);
    expect(capability.staff).toEqual(["subscribe"]);
    expect(new Set(Object.values(capability).flat())).toEqual(new Set(["subscribe"]));
  });

  it("refuses a signed-out request", async () => {
    expect((await get("/api/realtime/token", "")).status).toBe(401);
  });
});
