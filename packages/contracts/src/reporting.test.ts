import { describe, expect, it } from "vitest";
import {
  AUDIT_ACTION_GROUP_KEYS,
  AUDIT_ACTION_GROUPS,
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  auditExportQuerySchema,
  auditListQuerySchema,
  EXCEPTION_KINDS,
  exceptionsExportQuerySchema,
  exceptionsQuerySchema,
  REPORT_MESSAGES,
  reportRangeQuerySchema,
} from "./index";

/** The reporting contracts (FEATURE-0701 task 1.2; EPIC-07/D3, D11, D13, D16). */

const STAFF = "0194f5a0-0000-7000-8000-000000000001";

const issuesOf = (result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) => result.error?.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) ?? [];
const fieldsOf = (result: Parameters<typeof issuesOf>[0]) =>
  result.error?.issues.map((issue) => issue.path.join(".")) ?? [];

describe("AUDIT_ACTION_GROUPS", () => {
  it("puts every audit action in exactly one group", () => {
    const grouped = Object.values(AUDIT_ACTION_GROUPS).flat();
    expect([...grouped].sort()).toEqual([...AUDIT_ACTIONS].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });

  it("names the groups in the viewer's order, money first", () => {
    expect(AUDIT_ACTION_GROUP_KEYS).toEqual([
      "money",
      "service",
      "staff",
      "security",
      "menu",
      "lounge",
      "inn",
      "stock",
      "requests",
    ]);
    expect(AUDIT_ACTION_GROUPS.money).toEqual(
      expect.arrayContaining(["payment.manual", "adjustment.applied", "bill.voided", "day.closed"]),
    );
    expect(AUDIT_ACTION_GROUPS.security).toContain("report.exported");
  });

  it("adds report.exported and the report entity type", () => {
    expect(AUDIT_ACTIONS).toContain("report.exported");
    expect(AUDIT_ENTITY_TYPES).toContain("report");
  });
});

describe("the range query (D3, D16)", () => {
  it("takes two real dates, both ends counted", () => {
    expect(reportRangeQuerySchema.parse({ from: "2026-12-01", to: "2026-12-07" })).toEqual({
      from: "2026-12-01",
      to: "2026-12-07",
    });
    expect(reportRangeQuerySchema.safeParse({ from: "2026-12-07", to: "2026-12-07" }).success).toBe(
      true,
    );
    expect(reportRangeQuerySchema.safeParse({ from: "2024-02-29", to: "2024-03-01" }).success).toBe(
      true,
    );
  });

  it("refuses a date that is not real, or not YYYY-MM-DD", () => {
    for (const bad of [
      "2026-02-30",
      "2025-02-29",
      "2026-13-01",
      "2026-12-32",
      "yesterday",
      "12/01/2026",
    ]) {
      expect(fieldsOf(reportRangeQuerySchema.safeParse({ from: bad, to: "2026-12-31" }))).toEqual([
        "from",
      ]);
    }
    expect(fieldsOf(reportRangeQuerySchema.safeParse({ from: "2026-12-01" }))).toEqual(["to"]);
  });

  it("refuses the dates the wrong way round, on `to`", () => {
    expect(
      issuesOf(reportRangeQuerySchema.safeParse({ from: "2026-12-08", to: "2026-12-07" })),
    ).toEqual([`to: ${REPORT_MESSAGES.endBeforeStart}`]);
  });

  it("allows 366 days and refuses 367, on `to`", () => {
    expect(reportRangeQuerySchema.safeParse({ from: "2026-01-01", to: "2027-01-01" }).success).toBe(
      true,
    );
    expect(
      issuesOf(reportRangeQuerySchema.safeParse({ from: "2026-01-01", to: "2027-01-02" })),
    ).toEqual(["to: Choose at most 366 days"]);
  });
});

describe("the exceptions query (D11, D12)", () => {
  const range = { from: "2026-12-01", to: "2026-12-07" };

  it("reads `kinds` as a comma-separated list", () => {
    expect(
      exceptionsQuerySchema.parse({ ...range, kinds: "discount,comp,discount" }),
    ).toMatchObject({
      kinds: ["discount", "comp"],
    });
    expect(exceptionsQuerySchema.parse(range).kinds).toBeUndefined();
    expect(
      exceptionsQuerySchema.parse({ ...range, kinds: EXCEPTION_KINDS.join(",") }).kinds,
    ).toEqual([...EXCEPTION_KINDS]);
  });

  it("refuses an unknown kind, a staff id that is not a uuid and a bad range, each on its field", () => {
    expect(fieldsOf(exceptionsQuerySchema.safeParse({ ...range, kinds: "discount,tips" }))).toEqual(
      ["kinds"],
    );
    expect(fieldsOf(exceptionsQuerySchema.safeParse({ ...range, staffId: "dawit" }))).toEqual([
      "staffId",
    ]);
    expect(exceptionsQuerySchema.safeParse({ ...range, staffId: STAFF }).success).toBe(true);
    expect(
      fieldsOf(exceptionsQuerySchema.safeParse({ from: "2026-12-08", to: "2026-12-01" })),
    ).toEqual(["to"]);
  });

  it("has no cursor on the export", () => {
    const parsed = exceptionsExportQuerySchema.parse({ ...range, cursor: "abc" });
    expect(parsed).not.toHaveProperty("cursor");
  });
});

describe("the audit list query (D13)", () => {
  it("takes every filter as optional, and the range defaults in the use case", () => {
    expect(auditListQuerySchema.parse({})).toEqual({});
    expect(
      auditListQuerySchema.parse({
        from: "2026-12-13",
        to: "2026-12-14",
        actorId: STAFF,
        group: "money",
        actions: "payment.manual,adjustment.applied",
        outcome: "denied",
        category: "security",
      }),
    ).toMatchObject({ group: "money", actions: ["payment.manual", "adjustment.applied"] });
  });

  it("refuses an unknown action or group", () => {
    expect(
      fieldsOf(auditListQuerySchema.safeParse({ actions: "payment.manual,payment.stolen" })),
    ).toEqual(["actions"]);
    expect(fieldsOf(auditListQuerySchema.safeParse({ group: "money-changes" }))).toEqual(["group"]);
  });

  it("asks for the record's type and id together, on `entityId`", () => {
    expect(auditListQuerySchema.safeParse({ entityType: "bill", entityId: STAFF }).success).toBe(
      true,
    );
    expect(fieldsOf(auditListQuerySchema.safeParse({ entityType: "bill" }))).toEqual(["entityId"]);
    expect(fieldsOf(auditListQuerySchema.safeParse({ entityId: STAFF }))).toEqual(["entityId"]);
  });

  it("checks the range when both ends are given", () => {
    expect(
      fieldsOf(auditListQuerySchema.safeParse({ from: "2026-12-14", to: "2026-12-13" })),
    ).toEqual(["to"]);
    expect(
      fieldsOf(auditExportQuerySchema.safeParse({ from: "2025-01-01", to: "2026-12-14" })),
    ).toEqual(["to"]);
    expect(fieldsOf(auditListQuerySchema.safeParse({ from: "yesterday" }))).toEqual(["from"]);
  });
});
