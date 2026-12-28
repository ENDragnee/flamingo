import { AUDIT_ACTIONS, MAX_RANGE_DAYS } from "@waldo/contracts";
import {
  actionFilter,
  allocate,
  currentBusinessDate,
  datesOf,
  daysIn,
  decodeCursor,
  encodeCursor,
  EXCEPTION_KINDS,
  exportFilename,
  groupOfAction,
  instant,
  instantsOf,
  kindsOf,
  money,
  plain,
  presetRange,
  previousRange,
  rangeRefusal,
  REPORT_PRESETS,
  toCsv,
} from "@waldo/core/reporting";
import { describe, expect, it } from "vitest";

/**
 * The reporting domain (FEATURE-0701 task 1.3; EPIC-07/D3, D5, D11 to D14):
 * dates and presets, the station split, the cursor codec, the action
 * groups and the CSV writer. Pure, no database.
 */

const ZONE = "Africa/Addis_Ababa";

describe("the current business date and presets (D3)", () => {
  it("is the open day's date at 01:00 the next morning", () => {
    const now = new Date("2026-12-13T22:00:00Z"); // 01:00 on 14 December in Addis Ababa
    const current = currentBusinessDate({ businessDate: "2026-12-13" }, now, ZONE);
    expect(current).toBe("2026-12-13");
    expect(presetRange("today", current)).toEqual({ from: "2026-12-13", to: "2026-12-13" });
    // With no day open it is the calendar date.
    expect(currentBusinessDate(null, now, ZONE)).toBe("2026-12-14");
  });

  it("starts a week on Monday and runs it to Sunday", () => {
    // 13 December 2026 is a Sunday, 14 December a Monday.
    expect(presetRange("this-week", "2026-12-13")).toEqual({
      from: "2026-12-07",
      to: "2026-12-13",
    });
    expect(presetRange("this-week", "2026-12-14")).toEqual({
      from: "2026-12-14",
      to: "2026-12-20",
    });
    expect(presetRange("last-week", "2026-12-14")).toEqual({
      from: "2026-12-07",
      to: "2026-12-13",
    });
    expect(presetRange("this-week", "2026-12-16")).toEqual({
      from: "2026-12-14",
      to: "2026-12-20",
    });
  });

  it("computes the other presets from the current date", () => {
    expect(presetRange("yesterday", "2026-12-01")).toEqual({
      from: "2026-11-30",
      to: "2026-11-30",
    });
    expect(presetRange("last-7-days", "2026-12-14")).toEqual({
      from: "2026-12-08",
      to: "2026-12-14",
    });
    expect(presetRange("this-month", "2026-12-14")).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(presetRange("this-month", "2028-02-10")).toEqual({
      from: "2028-02-01",
      to: "2028-02-29",
    });
    expect(presetRange("last-month", "2026-12-14")).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(presetRange("last-month", "2027-01-05")).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
    for (const preset of REPORT_PRESETS) {
      expect(rangeRefusal(presetRange(preset, "2026-12-14"))).toBeNull();
    }
  });

  it("refuses 367 days and a reversed range on `to`, and allows 366", () => {
    expect(rangeRefusal({ from: "2026-01-01", to: "2027-01-01" })).toBeNull();
    expect(daysIn({ from: "2026-01-01", to: "2027-01-01" })).toBe(MAX_RANGE_DAYS);
    expect(rangeRefusal({ from: "2026-01-01", to: "2027-01-02" })).toEqual({
      code: "validation",
      message: "Some fields are not valid",
      fields: [{ field: "to", messages: ["Choose at most 366 days"] }],
    });
    expect(rangeRefusal({ from: "2026-12-08", to: "2026-12-07" })?.fields).toEqual([
      { field: "to", messages: ["The end date is before the start date"] },
    ]);
  });

  it("lists every date of a range and the period before it", () => {
    expect(datesOf({ from: "2026-12-30", to: "2027-01-02" })).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
    expect(previousRange({ from: "2026-12-08", to: "2026-12-14" })).toEqual({
      from: "2026-12-01",
      to: "2026-12-07",
    });
  });

  it("turns calendar dates into the instants of the venue's days", () => {
    expect(instantsOf({ from: "2026-12-13", to: "2026-12-14" }, ZONE)).toEqual({
      start: new Date("2026-12-12T21:00:00Z"),
      end: new Date("2026-12-14T21:00:00Z"),
    });
    // Daylight saving: London is on GMT in January and on BST in July.
    expect(instantsOf({ from: "2026-07-01", to: "2026-07-01" }, "Europe/London").start).toEqual(
      new Date("2026-06-30T23:00:00Z"),
    );
  });
});

describe("allocate (D5)", () => {
  it("gives 133.34 ETB to the bar and 66.66 ETB to the kitchen (Santim left over)", () => {
    // Two 100 ETB drinks and one 100 ETB dish, a 100 ETB bill discount, paid 200 ETB.
    const shares = allocate(20_000, [
      { id: "line-1-bar", net: 10_000 },
      { id: "line-2-bar", net: 10_000 },
      { id: "line-3-kitchen", net: 10_000 },
    ]);
    expect(shares).toEqual([
      { id: "line-1-bar", amount: 6_667 },
      { id: "line-2-bar", amount: 6_667 },
      { id: "line-3-kitchen", amount: 6_666 },
    ]);
  });

  it("hands the santim left over to the largest remainders, ties by line id", () => {
    expect(
      allocate(100, [
        { id: "b", net: 1 },
        { id: "a", net: 1 },
        { id: "c", net: 1 },
      ]),
    ).toEqual([
      { id: "b", amount: 33 },
      { id: "a", amount: 34 },
      { id: "c", amount: 33 },
    ]);
    // 1000 × 2/3 = 666.67 and 1000 × 1/3 = 333.33: the larger remainder gets the santim.
    expect(
      allocate(1_000, [
        { id: "a", net: 1 },
        { id: "b", net: 2 },
      ]),
    ).toEqual([
      { id: "a", amount: 333 },
      { id: "b", amount: 667 },
    ]);
  });

  it("always adds up to its amount", () => {
    let seed = 42;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    for (let bill = 0; bill < 500; bill++) {
      const lines = Array.from({ length: 1 + Math.floor(random() * 8) }, (_, index) => ({
        id: `line-${index}`,
        net: Math.floor(random() * 5) === 0 ? 0 : Math.floor(random() * 500_000),
      }));
      const amount = Math.floor(random() * 2_000_000);
      const shares = allocate(amount, lines);
      expect(shares.reduce((sum, share) => sum + share.amount, 0)).toBe(amount);
      expect(shares.every((share) => share.amount >= 0)).toBe(true);
    }
    expect(allocate(500, [])).toEqual([]);
    // Every line comped: shared equally.
    expect(
      allocate(3, [
        { id: "a", net: 0 },
        { id: "b", net: 0 },
      ]),
    ).toEqual([
      { id: "a", amount: 2 },
      { id: "b", amount: 1 },
    ]);
  });
});

describe("the exception kinds (D11)", () => {
  it("keeps a filter's kinds in the report's order, all with none", () => {
    expect(kindsOf(undefined)).toEqual([...EXCEPTION_KINDS]);
    expect(kindsOf([])).toEqual([...EXCEPTION_KINDS]);
    expect(kindsOf(["overpayment", "discount"])).toEqual(["discount", "overpayment"]);
  });
});

describe("the cursor codec (D12)", () => {
  const at = new Date("2026-12-14T08:30:00.123Z");

  it("decodes what it encoded", () => {
    const exceptions = encodeCursor("exceptions", {
      at,
      kind: "comp",
      id: "0194f5a0-0000-7000-8000-000000000001",
    });
    expect(decodeCursor("exceptions", exceptions)).toEqual({
      at,
      kind: "comp",
      id: "0194f5a0-0000-7000-8000-000000000001",
    });
    const audit = encodeCursor("audit", { at, id: "1234567" });
    expect(decodeCursor("audit", audit)).toEqual({ at, id: "1234567" });
    expect(audit).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("refuses a foreign cursor", () => {
    const audit = encodeCursor("audit", { at, id: "1234567" });
    expect(decodeCursor("exceptions", audit)).toBeNull();
    expect(
      decodeCursor("audit", encodeCursor("exceptions", { at, kind: "void", id: "x" })),
    ).toBeNull();
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    for (const bad of [
      "",
      "not a cursor!",
      "bm90IGpzb24",
      encode({ l: "audit", at: "yesterday", id: "1" }),
      encode({ l: "audit", at: at.toISOString(), id: "12a" }),
      encode({ l: "exceptions", at: at.toISOString(), kind: "tips", id: "x" }),
      encode(["audit", at.toISOString(), "1"]),
      encode({ l: "inn", at: at.toISOString(), id: "1" }),
    ]) {
      expect(decodeCursor("audit", bad) ?? decodeCursor("exceptions", bad)).toBeNull();
    }
  });
});

describe("the audit action groups (D13)", () => {
  it("finds every action's group, and filters by group and actions together", () => {
    for (const action of AUDIT_ACTIONS) expect(groupOfAction(action)).toBeDefined();
    expect(groupOfAction("payment.manual")).toBe("money");
    expect(groupOfAction("round.rejected")).toBe("service");
    expect(groupOfAction("report.exported")).toBe("security");
    expect(groupOfAction("nothing.happened")).toBeUndefined();
    expect(actionFilter(undefined, undefined)).toBeUndefined();
    expect(actionFilter(undefined, ["bill.voided"])).toEqual(["bill.voided"]);
    expect(actionFilter("money", ["bill.voided", "round.rejected"])).toEqual(["bill.voided"]);
    expect(actionFilter("service", undefined)).toEqual(["round.rejected"]);
    expect(actionFilter("service", ["bill.voided"])).toEqual([]);
  });
});

describe("toCsv (D14)", () => {
  it("quotes a cell that starts like a formula as text", () => {
    const text = toCsv(
      ["Tab", "Amount"],
      [
        ['=HYPERLINK("x")', money(-1_250)],
        ["+251911", money(123_450)],
        ["-5", 3],
        ["@me", null],
        ["\tTab", undefined],
        ["Hana", plain("2026-12-14")],
      ],
    );
    expect(text).toBe(
      [
        "Tab,Amount",
        `"'=HYPERLINK(""x"")",-12.50`,
        "'+251911,1234.50",
        "'-5,3",
        "'@me,",
        "'\tTab,",
        "Hana,2026-12-14",
        "",
      ].join("\r\n"),
    );
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(toCsv(["a"], [["Abebe, Kebede"], ['say "hi"'], ["two\nlines"]])).toBe(
      'a\r\n"Abebe, Kebede"\r\n"say ""hi"""\r\n"two\nlines"\r\n',
    );
  });

  it("writes money with a dot and two decimals, and instants in the venue's zone", () => {
    expect(money(0).text).toBe("0.00");
    expect(money(5).text).toBe("0.05");
    expect(money(100_000_000).text).toBe("1000000.00");
    expect(instant(new Date("2026-12-13T22:05:00Z"), ZONE).text).toBe("2026-12-14T01:05:00+03:00");
    expect(instant(new Date("2026-07-01T12:00:00Z"), "America/New_York").text).toBe(
      "2026-07-01T08:00:00-04:00",
    );
    expect(exportFilename("revenue", { from: "2026-12-01", to: "2026-12-07" })).toBe(
      "flamingo-revenue-2026-12-01-to-2026-12-07.csv",
    );
  });
});
