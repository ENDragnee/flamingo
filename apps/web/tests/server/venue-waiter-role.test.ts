import type { StaffActor } from "@waldo/capabilities";
import type { DiningTableView, RealtimeEvent, RealtimeTopic, StaffMember } from "@waldo/contracts";
import { createCore } from "@waldo/core";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { contextFor } from "@/server/context";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { createStaff, get, patch, post, signedInStaff } from "./helpers";
import { addSection, addTable, data, put } from "./venue-helpers";

/**
 * Losing the waiter role unassigns tables (FEATURE-0207, task 7.3;
 * venue-layout spec, "Waiter assignment"; D10): `staff` runs the listener
 * `createCore()` registers, inside its own transaction, through the mounted
 * `/api` route and against a real database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "role-boss@example.et");
// A second active admin, so the lock-out rule never applies here.
await createStaff("admin", "role-deputy@example.et");
const floor = await addSection("Floor", admin.cookie);
const table: Record<string, DiningTableView> = {};
for (const label of ["3", "4", "5", "6"])
  table[label] = await addTable(floor.id, label, admin.cookie);

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe(["floor"], (topic, event) => heard.push([topic, event]));
beforeEach(() => {
  heard.length = 0;
});

const waiterOf = async (label: string) =>
  (await db.diningTable.findUniqueOrThrow({ where: { id: table[label]!.id } })).waiterId;

async function give(label: string, waiterId: string) {
  const current = await db.diningTable.findUniqueOrThrow({ where: { id: table[label]!.id } });
  const response = await put(
    `/api/v1/venue/tables/${current.id}/waiter`,
    { waiterId, version: current.version },
    admin.cookie,
  );
  expect(response.status).toBe(200);
}

const staffMember = async (id: string) =>
  data<StaffMember[]>(await get("/api/v1/staff", admin.cookie)).then((all) =>
    all.find((member) => member.id === id)!,
  );

describe("losing the waiter role", () => {
  it("Waiter deactivated: tables 3 and 4 become unassigned", async () => {
    const waiter = await createStaff("waiter", "dawit@example.et");
    await give("3", waiter.id);
    await give("4", waiter.id);

    const response = await post(`/api/v1/staff/${waiter.id}/deactivate`, {}, admin.cookie);
    expect(response.status).toBe(200);
    expect(await waiterOf("3")).toBeNull();
    expect(await waiterOf("4")).toBeNull();
    expect(heard).toContainEqual(["floor", { type: "venue.changed", id: table["3"]!.id }]);
    expect(heard).toContainEqual(["floor", { type: "venue.changed", id: table["4"]!.id }]);
    expect(
      await db.auditEntry.count({
        where: {
          action: "venue.waiter-unassigned",
          entityId: { in: [table["3"]!.id, table["4"]!.id] },
        },
      }),
    ).toBe(2);
  });

  it("Waiter becomes a cashier: table 5 becomes unassigned", async () => {
    const waiter = await createStaff("waiter", "eden@example.et");
    await give("5", waiter.id);
    const member = await staffMember(waiter.id);

    const response = await patch(
      `/api/v1/staff/${waiter.id}`,
      { name: member.name, role: "cashier", version: member.version },
      admin.cookie,
    );
    expect(response.status).toBe(200);
    expect(await waiterOf("5")).toBeNull();
    expect(heard).toContainEqual(["floor", { type: "venue.changed", id: table["5"]!.id }]);
  });

  it("keeps the tables of a waiter whose name changes but who stays a waiter", async () => {
    const waiter = await createStaff("waiter", "fikir@example.et");
    await give("6", waiter.id);
    const member = await staffMember(waiter.id);

    const response = await patch(
      `/api/v1/staff/${waiter.id}`,
      { name: "Fikirte", role: "waiter", version: member.version },
      admin.cookie,
    );
    expect(response.status).toBe(200);
    expect(await waiterOf("6")).toBe(waiter.id);
  });

  it("leaves the assignment in place when the staff change fails", async () => {
    const waiter = await createStaff("waiter", "genet@example.et");
    await give("3", waiter.id);
    heard.length = 0;
    const actor = {
      id: admin.id,
      name: "role-boss",
      role: "admin",
      grants: "*",
      flags: new Set(),
      mustChangePassword: false,
      sessionId: "test-session",
    } as StaffActor;
    // The staff change's own audit entry is written after the listener ran;
    // failing it rolls back the whole transaction.
    const ctx = {
      ...contextFor(actor),
      audit: {
        inTransaction: async (_tx: unknown, entry: { action: string }) => {
          if (entry.action === "staff.deactivated") throw new Error("audit store down");
        },
      },
    } as unknown as ReturnType<typeof contextFor>;

    await expect(createCore().staff.deactivate(ctx, waiter.id)).rejects.toThrow("audit store down");
    expect(await waiterOf("3")).toBe(waiter.id);
    expect((await staffMember(waiter.id)).status).toBe("active");
    expect(heard).toEqual([]);
  });
});
