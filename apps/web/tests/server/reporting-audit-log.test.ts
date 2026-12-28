import { openApiDocument } from "@waldo/api";
import { AUDIT_ACTION_GROUPS, MAX_EXPORT_ROWS, REPORT_MESSAGES } from "@waldo/contracts";
import { encodeCursor } from "@waldo/core/reporting";
import type { Prisma } from "@waldo/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { get, putFlag, signedInStaff } from "./helpers";
import { dataOf, errorOf } from "./service-helpers";

/**
 * The audit log viewer (FEATURE-0706; EPIC-07/D12 to D14, D16) through the
 * mounted API, against a real database. The entries are written with fixed
 * `at` values around midnight in Addis Ababa (UTC+3, the venue's default
 * zone), on dates the other requests of this file never write on.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** An instant on the venue's clock. */
const at = (local: string) => new Date(`${local}+03:00`);

type Entry = {
  id: string;
  at: string;
  actor: { id: string; name: string } | null;
  actorLabel: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  reason: string | null;
  outcome: string;
  category: string;
};
type Page = { entries: Entry[]; nextCursor: string | null };
type Detail = Entry & {
  before: unknown;
  after: unknown;
  changes: { changes: { path: string; before: unknown; after: unknown; kind: string }[] };
  metadata: unknown;
  requestId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
};

const admin = await signedInStaff("admin", "audit-viewer-boss@example.et");
const cashier = await signedInStaff("cashier", "audit-viewer-cashier@example.et");
const otherCashier = await signedInStaff("cashier", "audit-viewer-till2@example.et");
const waiter = await signedInStaff("waiter", "audit-viewer-waiter@example.et");

const list = async (query: string, cookie = admin.cookie) => {
  const response = await get(`/api/v1/audit?${query}`, cookie);
  expect(response.status).toBe(200);
  return dataOf<Page>(response);
};
const refusal = async (path: string) => {
  const response = await get(path, admin.cookie);
  const error = await errorOf(response);
  const fields = (error.details?.fields ?? []) as { field: string; messages: string[] }[];
  return { status: response.status, code: error.code, fields };
};

/** Writes an entry as the audit sink would, at a fixed instant; gives its id. */
async function entry(data: Partial<Prisma.AuditEntryUncheckedCreateInput> & { at: Date }) {
  const row = await db.auditEntry.create({
    data: { action: "payment.recorded", entityType: "payment", ...data },
    select: { id: true },
  });
  return row.id.toString();
}

const ids: Record<string, string> = {};

beforeAll(async () => {
  // 13 to 15 March: the cashier's entries just inside and outside 14 March.
  ids.lastOf13 = await entry({ at: at("2026-03-13T23:59:59.999"), actorId: cashier.id });
  ids.firstOf14 = await entry({ at: at("2026-03-14T00:00:00.000"), actorId: cashier.id });
  ids.lastOf14 = await entry({
    at: at("2026-03-14T23:59:59.999"),
    actorId: cashier.id,
    action: "adjustment.applied",
    entityType: "adjustment",
  });
  ids.firstOf15 = await entry({
    at: at("2026-03-15T00:00:00.000"),
    actorId: cashier.id,
    action: "day.closed",
    entityType: "business-day",
  });
  ids.otherTill = await entry({ at: at("2026-03-14T12:00"), actorId: otherCashier.id });

  // 14 March: one entry of each kind the groups split.
  ids.voided = await entry({
    at: at("2026-03-14T13:00"),
    actorId: admin.id,
    action: "bill.voided",
    entityType: "bill",
    reason: '=HYPERLINK("x")',
  });
  ids.folio = await entry({
    at: at("2026-03-14T13:05"),
    actorId: admin.id,
    action: "folio.posted",
    entityType: "folio",
  });
  ids.round = await entry({
    at: at("2026-03-14T13:10"),
    actorId: cashier.id,
    action: "round.rejected",
    entityType: "round",
  });
  ids.staff = await entry({
    at: at("2026-03-14T13:15"),
    actorId: admin.id,
    action: "staff.updated",
    entityType: "staff",
  });

  // One booking's history, and another booking's.
  ids.booked = await entry({
    at: at("2026-03-14T09:00"),
    actorId: admin.id,
    action: "booking.created",
    entityType: "booking",
    entityId: "booking-1",
    after: { status: "confirmed", nights: 2 },
  });
  ids.changed = await entry({
    at: at("2026-03-14T10:00"),
    actorId: admin.id,
    action: "booking.changed",
    entityType: "booking",
    entityId: "booking-1",
    before: { status: "confirmed", nights: 2 },
    after: { status: "confirmed", nights: 3 },
  });
  ids.otherBooking = await entry({
    at: at("2026-03-14T10:30"),
    actorId: admin.id,
    action: "booking.changed",
    entityType: "booking",
    entityId: "booking-2",
  });

  // A refused request and a failed sign-in, as the guard and the sign-in write them.
  ids.denied = await entry({
    at: at("2026-03-14T08:00"),
    actorId: waiter.id,
    action: "auth.denied",
    entityType: "audit",
    category: "security",
    outcome: "denied",
    severity: "warning",
    metadata: { permission: "staff.audit.view", reason: "not-granted" },
  });
  ids.signIn = await entry({
    at: at("2026-03-14T07:00"),
    actorLabel: "nobody@example.et",
    action: "auth.sign-in-failed",
    entityType: "session",
    category: "security",
    outcome: "denied",
    severity: "warning",
  });
});

describe("the audit list (D12, D13)", () => {
  it("lists one cashier's entries of one date, by the venue's calendar (Filter by staff member)", async () => {
    const page = await list(`from=2026-03-14&to=2026-03-14&actorId=${cashier.id}`);
    expect(page.entries.map((e) => e.id)).toEqual([ids.lastOf14, ids.round, ids.firstOf14]);
    expect(page.entries[0]).toMatchObject({
      at: at("2026-03-14T23:59:59.999").toISOString(),
      actor: { id: cashier.id, name: "audit-viewer-cashier" },
      action: "adjustment.applied",
      outcome: "success",
    });
    expect(page.nextCursor).toBeNull();

    const twoDays = await list(`from=2026-03-14&to=2026-03-15&actorId=${cashier.id}`);
    expect(twoDays.entries.map((e) => e.id)).toEqual([
      ids.firstOf15,
      ids.lastOf14,
      ids.round,
      ids.firstOf14,
    ]);
  });

  it("lists only money's actions for the money group (Money changes)", async () => {
    const page = await list("from=2026-03-14&to=2026-03-14&group=money");
    const money: readonly string[] = AUDIT_ACTION_GROUPS.money;
    expect(page.entries.length).toBeGreaterThan(0);
    expect(page.entries.every((e) => money.includes(e.action))).toBe(true);
    expect(page.entries.map((e) => e.id)).toEqual([
      ids.lastOf14,
      ids.folio,
      ids.voided,
      ids.otherTill,
      ids.firstOf14,
    ]);

    // `group` and `actions` are ANDed.
    const both = await list(
      "from=2026-03-14&to=2026-03-14&group=money&actions=payment.recorded,round.rejected",
    );
    expect(both.entries.map((e) => e.id)).toEqual([ids.otherTill, ids.firstOf14]);
    const neither = await list("from=2026-03-14&to=2026-03-14&group=service&actions=bill.voided");
    expect(neither.entries).toEqual([]);
    const service = await list("from=2026-03-14&to=2026-03-14&actions=round.rejected");
    expect(service.entries.map((e) => e.id)).toEqual([ids.round]);
  });

  it("lists every entry of one record, and each shows its changes (History of one record)", async () => {
    const page = await list("from=2026-03-14&to=2026-03-14&entityType=booking&entityId=booking-1");
    expect(page.entries.map((e) => e.id)).toEqual([ids.changed, ids.booked]);

    const changed = await dataOf<Detail>(await get(`/api/v1/audit/${ids.changed}`, admin.cookie));
    expect(changed.changes.changes).toEqual([
      { path: "nights", before: 2, after: 3, kind: "changed" },
    ]);
    const booked = await dataOf<Detail>(await get(`/api/v1/audit/${ids.booked}`, admin.cookie));
    // Postgres keeps `jsonb` keys in its own order, shorter first.
    expect(booked.changes.changes.map(({ path, kind }) => ({ path, kind }))).toEqual([
      { path: "nights", kind: "added" },
      { path: "status", kind: "added" },
    ]);
  });

  it("lists refused requests and failed sign-ins with outcome denied", async () => {
    const page = await list("from=2026-03-14&to=2026-03-14&outcome=denied");
    expect(page.entries.map((e) => e.id)).toEqual([ids.denied, ids.signIn]);
    expect(page.entries[1]).toMatchObject({
      actor: null,
      actorLabel: "nobody@example.et",
      action: "auth.sign-in-failed",
      category: "security",
    });
    const security = await list("from=2026-03-14&to=2026-03-14&category=security");
    expect(security.entries.map((e) => e.id)).toEqual([ids.denied, ids.signIn]);
    const failed = await list("from=2026-03-14&to=2026-03-14&outcome=failure");
    expect(failed.entries).toEqual([]);
  });

  it("defaults both dates to the venue's calendar date, not the business date (D3)", async () => {
    // 00:30 on 15 March: the calendar date is 15 March, whatever day is open.
    vi.spyOn(clock, "now").mockReturnValue(at("2026-03-15T00:30"));
    const page = await list(`actorId=${cashier.id}`);
    expect(page.entries.map((e) => e.id)).toEqual([ids.firstOf15]);
    const fromOnly = await list(`from=2026-03-14&actorId=${cashier.id}`);
    expect(fromOnly.entries.map((e) => e.id)).toEqual([
      ids.firstOf15,
      ids.lastOf14,
      ids.round,
      ids.firstOf14,
    ]);
    // `to` alone before today leaves `from` after it.
    expect(await refusal("/api/v1/audit?to=2026-03-14")).toMatchObject({
      status: 422,
      fields: [{ field: "to", messages: [REPORT_MESSAGES.endBeforeStart] }],
    });
  });

  it("pages 120 entries in three, none twice and none missed when many share one `at` (D12)", async () => {
    const shared = at("2026-03-20T12:00");
    const written: string[] = [];
    for (let n = 0; n < 120; n++) {
      // 60 of them at one instant, the rest a minute apart before it.
      const when = n < 60 ? new Date(shared.getTime() - (60 - n) * 60_000) : shared;
      written.push(await entry({ at: when, actorId: otherCashier.id, action: "stock.wasted" }));
    }
    const seen: string[] = [];
    const sizes: number[] = [];
    let cursor: string | null = null;
    do {
      const query: string = `from=2026-03-20&to=2026-03-20${cursor ? `&cursor=${cursor}` : ""}`;
      const page = await list(query);
      sizes.push(page.entries.length);
      seen.push(...page.entries.map((e) => e.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(sizes).toEqual([50, 50, 20]);
    // Newest first, then id descending: the shared instant's in id order, newest id first.
    expect(seen).toEqual([...written.slice(60).reverse(), ...written.slice(0, 60).reverse()]);
  });

  it("names every refusal of D16", async () => {
    const anyMessage = expect.any(Array);
    const onField = (field: string, message?: string) => ({
      status: 422,
      code: "validation",
      fields: [{ field, messages: message === undefined ? anyMessage : [message] }],
    });
    expect(await refusal("/api/v1/audit?from=2026-03-15&to=2026-03-14")).toMatchObject(
      onField("to", REPORT_MESSAGES.endBeforeStart),
    );
    expect(await refusal("/api/v1/audit?from=2025-03-14&to=2026-03-15")).toMatchObject(
      onField("to", REPORT_MESSAGES.rangeTooLong),
    );
    expect(await refusal("/api/v1/audit?from=2026-02-30")).toMatchObject(onField("from"));
    expect(await refusal("/api/v1/audit?actions=payment.recorded,payment.stolen")).toMatchObject(
      onField("actions"),
    );
    expect(await refusal("/api/v1/audit?group=gossip")).toMatchObject(onField("group"));
    expect(await refusal("/api/v1/audit?entityType=booking")).toMatchObject(
      onField("entityId", REPORT_MESSAGES.entityPair),
    );
    expect(await refusal("/api/v1/audit?entityId=booking-1")).toMatchObject(
      onField("entityId", REPORT_MESSAGES.entityPair),
    );
    expect(await refusal("/api/v1/audit?actorId=dawit")).toMatchObject(onField("actorId"));
    expect(await refusal("/api/v1/audit?cursor=not-a-cursor")).toMatchObject(
      onField("cursor", REPORT_MESSAGES.badCursor),
    );
    const foreign = encodeCursor("exceptions", { at: new Date(), kind: "comp", id: "1" });
    expect(await refusal(`/api/v1/audit?cursor=${foreign}`)).toMatchObject(
      onField("cursor", REPORT_MESSAGES.badCursor),
    );
    // A uuid with no account lists nothing.
    const nobody = await list(
      "from=2026-03-14&to=2026-03-14&actorId=00000000-0000-4000-8000-000000000000",
    );
    expect(nobody.entries).toEqual([]);
  });

  it("is not audited when read", async () => {
    const before = await db.auditEntry.count();
    await list("from=2026-03-14&to=2026-03-14");
    await get(`/api/v1/audit/${ids.changed}`, admin.cookie);
    await get("/api/v1/audit/actors", admin.cookie);
    expect(await db.auditEntry.count()).toBe(before);
  });
});

describe("one entry and the actors (D13)", () => {
  it("shows an entry's values and request as stored, a redacted ID number still redacted", async () => {
    await audit.record({
      action: "booking.changed",
      target: { type: "booking", id: "booking-redacted" },
      actor: { id: admin.id, label: "audit-viewer-boss" },
      before: { guest: { name: "Abebe", idNumber: "ET-0001" } },
      after: { guest: { name: "Abebe K.", idNumber: "ET-0002" } },
      metadata: { source: "front desk" },
      request: { requestId: "req-audit-1", ipAddress: "10.0.0.7", userAgent: "Tablet" },
    });
    const row = await db.auditEntry.findFirstOrThrow({
      where: { entityId: "booking-redacted" },
      select: { id: true },
    });
    const detail = await dataOf<Detail>(await get(`/api/v1/audit/${row.id}`, admin.cookie));
    expect(detail).toMatchObject({
      id: row.id.toString(),
      actor: { id: admin.id },
      action: "booking.changed",
      entityType: "booking",
      entityId: "booking-redacted",
      before: { guest: { name: "Abebe", idNumber: "[REDACTED]" } },
      after: { guest: { name: "Abebe K.", idNumber: "[REDACTED]" } },
      metadata: { source: "front desk" },
      requestId: "req-audit-1",
      ipAddress: "10.0.0.7",
      userAgent: "Tablet",
    });
    // Both sides masked alike, so the ID number is no change.
    expect(detail.changes.changes).toEqual([
      { path: "guest.name", before: "Abebe", after: "Abebe K.", kind: "changed" },
    ]);
    expect(JSON.stringify(detail)).not.toContain("ET-000");
  });

  it("answers not_found for an id that names no entry", async () => {
    for (const id of ["999999999", "9223372036854775807", "9999999999999999999"]) {
      const response = await get(`/api/v1/audit/${id}`, admin.cookie);
      expect(response.status).toBe(404);
      expect((await errorOf(response)).code).toBe("not_found");
    }
    expect(await refusal("/api/v1/audit/abc")).toMatchObject({
      status: 422,
      fields: [{ field: "id" }],
    });
  });

  it("lists every account for the staff filter, a deactivated one marked", async () => {
    await db.user.update({ where: { id: otherCashier.id }, data: { banned: true } });
    const response = await get("/api/v1/audit/actors", admin.cookie);
    expect(response.status).toBe(200);
    const { actors } = await dataOf<{
      actors: { id: string; name: string; deactivated: boolean }[];
    }>(response);
    expect(actors).toEqual(
      expect.arrayContaining([
        { id: otherCashier.id, name: "audit-viewer-till2", deactivated: true },
        { id: cashier.id, name: "audit-viewer-cashier", deactivated: false },
        { id: admin.id, name: "audit-viewer-boss", deactivated: false },
      ]),
    );
    const names = actors.map((a) => a.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });
});

describe("the export (D14)", () => {
  it("writes the filtered entries as CSV and records report.exported", async () => {
    const response = await get(
      "/api/v1/audit/export?from=2026-03-14&to=2026-03-14&group=money",
      admin.cookie,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="flamingo-audit-2026-03-14-to-2026-03-14.csv"',
    );
    const text = (await response.text()).replace(/^\uFEFF/, "");
    const lines = text.trimEnd().split("\r\n");
    expect(lines[0]).toBe(
      "Entry,At,Staff member,Staff id,Actor label,Action,Group,Record type,Record id,Reason,Category,Outcome,Severity,Changes,Details,Request id,IP address,User agent",
    );
    expect(lines).toHaveLength(6);
    expect(lines[1]).toMatch(
      new RegExp(
        `^${ids.lastOf14},2026-03-14T23:59:59\\+03:00,audit-viewer-cashier,${cashier.id},,adjustment.applied,money,adjustment,`,
      ),
    );
    // A reason that looks like a formula is text.
    const voided = lines.find((line) => line.startsWith(`${ids.voided},`));
    expect(voided).toContain(`"'=HYPERLINK(""x"")"`);

    const recorded = await db.auditEntry.findFirstOrThrow({
      where: { action: "report.exported", actorId: admin.id },
      orderBy: { id: "desc" },
    });
    expect(recorded).toMatchObject({
      entityType: "report",
      entityId: "audit",
      category: "security",
      outcome: "success",
      after: { from: "2026-03-14", to: "2026-03-14", group: "money", rows: 5 },
    });
  });

  it("writes changes as text, without before and after", async () => {
    const response = await get(
      "/api/v1/audit/export?from=2026-03-14&to=2026-03-14&entityType=booking&entityId=booking-1",
      admin.cookie,
    );
    const lines = (await response.text()).trimEnd().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("nights: 2 → 3");
    expect(lines[2]).toContain('"nights: added 2; status: added ""confirmed"""');
  });

  it("refuses over 10,000 rows and records nothing (Too many rows)", async () => {
    const base = at("2026-04-01T08:00").getTime();
    const rows = Array.from({ length: MAX_EXPORT_ROWS }, (_, n) => ({
      at: new Date(base + n * 1000),
      action: "stock.wasted",
      entityType: "stock-item",
    }));
    await db.auditEntry.createMany({ data: rows });
    await entry({ at: at("2026-04-02T08:00"), action: "stock.wasted", entityType: "stock-item" });
    const exported = () =>
      db.auditEntry.count({ where: { action: "report.exported", actorId: admin.id } });
    const before = await exported();

    const tooMany = await refusal("/api/v1/audit/export?from=2026-04-01&to=2026-04-02");
    expect(tooMany).toMatchObject({
      status: 422,
      code: "validation",
      fields: [{ field: "to", messages: [REPORT_MESSAGES.tooManyRows] }],
    });
    expect(await exported()).toBe(before);

    const full = await get("/api/v1/audit/export?from=2026-04-01&to=2026-04-01", admin.cookie);
    expect(full.status).toBe(200);
    expect((await full.text()).trimEnd().split("\r\n")).toHaveLength(MAX_EXPORT_ROWS + 1);
    expect(await exported()).toBe(before + 1);
  }, 60_000);
});

describe("the routes (D2, D13)", () => {
  const paths = ["/audit", "/audit/actors", "/audit/export", `/audit/1`];

  it("refuses a waiter and a cashier (Waiter opens the audit log)", async () => {
    for (const path of paths) {
      for (const { cookie } of [waiter, cashier]) {
        const response = await get(`/api/v1${path}`, cookie);
        expect({ path, status: response.status }).toEqual({ path, status: 403 });
      }
    }
  });

  it("serves no write under /audit (No editing)", () => {
    const document = openApiDocument({ title: "Flamingo", version: "test" }).paths ?? {};
    const audits = Object.entries(document).filter(([path]) => path.startsWith("/audit"));
    expect(audits.map(([path]) => path).sort()).toEqual([
      "/audit",
      "/audit/actors",
      "/audit/export",
      "/audit/{id}",
    ]);
    for (const [, item] of audits) {
      expect(Object.keys(item ?? {}).filter((key) => key !== "parameters")).toEqual(["get"]);
    }
  });

  it("answers while reporting is off", async () => {
    expect((await putFlag("reporting", { defaultValue: false }, admin.cookie)).status).toBe(200);
    expect(
      (await get("/api/v1/reports/tips?from=2026-03-14&to=2026-03-14", admin.cookie)).status,
    ).toBe(403);
    for (const path of [
      "/audit?from=2026-03-14&to=2026-03-14",
      "/audit/actors",
      `/audit/${ids.changed}`,
    ]) {
      const response = await get(`/api/v1${path}`, admin.cookie);
      expect({ path, status: response.status }).toEqual({ path, status: 200 });
    }
    const exported = await get("/api/v1/audit/export?from=2026-03-14&to=2026-03-14", admin.cookie);
    expect(exported.status).toBe(200);
  });
});
