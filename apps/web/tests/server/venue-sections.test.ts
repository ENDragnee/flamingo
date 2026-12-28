import type { RealtimeEvent, RealtimeTopic, SectionView } from "@waldo/contracts";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { auditEntries, get, patch, post, signedInStaff } from "./helpers";
import { addSection, addTable, data, del, errorOf, hoursFromNow, put } from "./venue-helpers";

/**
 * Sections (FEATURE-0206, task 6.1; venue-layout spec, "Sections"; D8)
 * through the mounted `/api` route, against a real database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "venue-boss@example.et");

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe(["floor", "cashier"], (topic, event) => heard.push([topic, event]));
beforeEach(() => {
  heard.length = 0;
});

const sections = async () => data<SectionView[]>(await get("/api/v1/venue/sections", admin.cookie));

describe("adding and renaming sections", () => {
  it("adds sections in order, audits each and tells the floor and the cashier", async () => {
    const vip = await addSection("VIP", admin.cookie);
    const lounge = await addSection("Lounge", admin.cookie);
    expect(lounge.sortOrder).toBe(vip.sortOrder + 1);
    expect((await sections()).map((section) => section.name)).toEqual(
      expect.arrayContaining(["VIP", "Lounge"]),
    );

    const [entry] = await auditEntries("venue.section-created", admin.id);
    expect(entry).toMatchObject({
      entityType: "section",
      entityId: vip.id,
      after: { name: "VIP" },
    });
    expect(heard).toContainEqual(["floor", { type: "venue.changed", id: lounge.id }]);
    expect(heard).toContainEqual(["cashier", { type: "venue.changed", id: lounge.id }]);
  });

  it("refuses a name a live section has, in any case", async () => {
    await addSection("Garden", admin.cookie);
    const response = await post("/api/v1/venue/sections", { name: "garden" }, admin.cookie);
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "conflict",
      message: "Section name already exists",
    });
  });

  it("renames with the version check", async () => {
    const terrace = await addSection("Terrace", admin.cookie);
    const renamed = await patch(
      `/api/v1/venue/sections/${terrace.id}`,
      { name: "Roof terrace", version: terrace.version },
      admin.cookie,
    );
    expect(renamed.status).toBe(200);
    expect(await data<SectionView>(renamed)).toMatchObject({
      name: "Roof terrace",
      version: 1,
    });

    const stale = await patch(
      `/api/v1/venue/sections/${terrace.id}`,
      { name: "Rooftop", version: terrace.version },
      admin.cookie,
    );
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");
  });

  it("is refused to anyone without venue.table.manage", async () => {
    const waiter = await signedInStaff("waiter", "venue-waiter@example.et");
    expect((await post("/api/v1/venue/sections", { name: "Bar" }, waiter.cookie)).status).toBe(403);
    expect((await get("/api/v1/venue/sections", waiter.cookie)).status).toBe(403);
  });
});

describe("reordering sections", () => {
  it("puts every live section in the new order in one call", async () => {
    const live = await sections();
    const reversed = [...live].reverse().map((section) => section.id);
    const response = await put("/api/v1/venue/sections/order", { ids: reversed }, admin.cookie);
    expect(response.status).toBe(200);
    expect((await sections()).map((section) => section.id)).toEqual(reversed);
    expect(await auditEntries("venue.sections-reordered", admin.id)).toHaveLength(1);
  });

  it("refuses a list that leaves a live section out", async () => {
    const [first] = await sections();
    const response = await put("/api/v1/venue/sections/order", { ids: [first!.id] }, admin.cookie);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe("record_changed");
  });
});

describe("removing sections", () => {
  it("Remove a section with tables: the section stays and admin is told to move or remove its tables first", async () => {
    const lounge = (await sections()).find((section) => section.name === "Lounge")!;
    await addTable(lounge.id, "L1", admin.cookie);

    const response = await del(`/api/v1/venue/sections/${lounge.id}`, admin.cookie);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).message).toBe(
      "This section still has tables. Move or remove its tables first",
    );
    expect((await sections()).map((section) => section.id)).toContain(lounge.id);
  });

  it("removes an empty section softly, and its name may be used again", async () => {
    const patio = await addSection("Patio", admin.cookie);
    const response = await del(`/api/v1/venue/sections/${patio.id}`, admin.cookie);
    expect(response.status).toBe(200);
    expect((await sections()).map((section) => section.id)).not.toContain(patio.id);
    expect(await db.section.findUnique({ where: { id: patio.id } })).toMatchObject({
      removedAt: expect.any(Date),
    });
    expect(await auditEntries("venue.section-removed", admin.id)).toHaveLength(1);

    const again = await addSection("Patio", admin.cookie);
    expect(again.id).not.toBe(patio.id);
    expect((await del(`/api/v1/venue/sections/${patio.id}`, admin.cookie)).status).toBe(404);
  });

  it("refuses a section with a booked section reservation that has not ended (EPIC-05/D15)", async () => {
    const terrace = await addSection("Booked terrace", admin.cookie);
    const booking = await db.reservation.create({
      data: {
        id: crypto.randomUUID(),
        guestName: "Rahel",
        phone: "+251911000000",
        partySize: 4,
        startsAt: hoursFromNow(24),
        endsAt: hoursFromNow(26),
        sectionId: terrace.id,
        createdById: admin.id,
      },
    });

    const response = await del(`/api/v1/venue/sections/${terrace.id}`, admin.cookie);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).message).toBe(
      "This section has a reservation that has not ended",
    );
    expect((await sections()).map((section) => section.id)).toContain(terrace.id);

    // Cancelled, it no longer holds the section.
    await db.reservation.update({
      where: { id: booking.id },
      data: { status: "cancelled", endedAt: new Date() },
    });
    expect((await del(`/api/v1/venue/sections/${terrace.id}`, admin.cookie)).status).toBe(200);
  });

  it("removes a section whose section reservations have ended", async () => {
    const porch = await addSection("Porch", admin.cookie);
    await db.reservation.create({
      data: {
        id: crypto.randomUUID(),
        guestName: "Nardos",
        phone: "+251911000000",
        partySize: 2,
        startsAt: hoursFromNow(-5),
        endsAt: hoursFromNow(-3),
        sectionId: porch.id,
        createdById: admin.id,
      },
    });
    expect((await del(`/api/v1/venue/sections/${porch.id}`, admin.cookie)).status).toBe(200);
  });
});
