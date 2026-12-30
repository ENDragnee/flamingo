import { describe, expect, it } from "vitest";
import { changeLine, factsOf, fieldName, hasNumber, logClock, valueText } from "./details";

describe("logClock", () => {
  it("reads the venue's clock, with the year", () => {
    const clock = logClock("Africa/Addis_Ababa");
    const at = "2026-12-31T21:30:05.000Z";
    expect(clock.date(at)).toBe("1 Jan 2027");
    expect(clock.time(at)).toBe("00:30");
    expect(clock.exact(at)).toBe("1 Jan 2027, 00:30:05");
  });
});

describe("a change", () => {
  it("names the field in words", () => {
    expect(fieldName("discountLimit")).toBe("Discount limit");
    expect(fieldName("methods.cardProvider")).toBe("Methods › card provider");
    expect(fieldName("")).toBe("Value");
  });

  it("shows values as they were stored", () => {
    expect(valueText("[REDACTED]")).toBe("[REDACTED]");
    expect(valueText(null)).toBe("none");
    expect(valueText("")).toBe("empty");
    expect(valueText(false)).toBe("false");
    expect(valueText(["a"])).toBe('[\n  "a"\n]');
  });

  it("says when a side was not set, unlike one stored as nothing", () => {
    const sidesOf = (kind: "added" | "removed" | "changed") =>
      changeLine({ path: "note", before: null, after: null, kind }).sides.map(({ text }) => text);
    expect(sidesOf("added")).toEqual(["not set", "none"]);
    expect(sidesOf("removed")).toEqual(["none", "not set"]);
    expect(sidesOf("changed")).toEqual(["none", "none"]);
  });

  it("finds a number at any depth", () => {
    expect(hasNumber({ a: [{ b: 1 }] })).toBe(true);
    expect(hasNumber({ a: ["1", null] })).toBe(false);
  });
});

describe("factsOf", () => {
  it("lists an object's fields, and keeps anything else whole", () => {
    expect(factsOf({ permission: "staff.audit.view", rowCount: 2 })).toEqual([
      { field: "Permission", text: "staff.audit.view" },
      { field: "Row count", text: "2" },
    ]);
    expect(factsOf("late")).toEqual([{ field: "Note", text: "late" }]);
    expect(factsOf(null)).toEqual([]);
  });
});
