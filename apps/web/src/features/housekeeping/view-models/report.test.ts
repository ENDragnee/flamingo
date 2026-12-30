import { describe, expect, it } from "vitest";
import { NOTE_MAX, readReport, reportBlockedText } from "./report";

describe("readReport", () => {
  it("puts the kind before the details, and leaves Other out", () => {
    expect(readReport("plumbing", " shower is leaking ").step).toEqual({
      to: "out_of_order",
      note: "Plumbing: shower is leaking",
    });
    expect(readReport("other", "Broken window").step?.note).toBe("Broken window");
  });

  it("asks for the kind and the details", () => {
    expect(readReport(null, "  ").problems).toEqual({
      kind: "Choose the kind of problem",
      details: "Say what is wrong",
    });
  });

  it("keeps the whole note to what the API takes", () => {
    const longest = "x".repeat(NOTE_MAX - "Electrical: ".length);
    expect(readReport("electrical", longest).step?.note).toHaveLength(NOTE_MAX);
    expect(readReport("electrical", `${longest}x`).problems).toEqual({
      details: "Use at most 188 characters",
    });
    expect(readReport("other", "x".repeat(NOTE_MAX)).step?.note).toHaveLength(NOTE_MAX);
  });
});

describe("reportBlockedText", () => {
  it("lets a room that is not occupied be reported", () => {
    for (const status of ["dirty", "cleaning", "ready"] as const) {
      expect(reportBlockedText("104", { status, outOfOrderNote: null })).toBeNull();
    }
  });

  it("says why it no longer can", () => {
    expect(reportBlockedText("104", { status: "occupied", outOfOrderNote: null })).toMatch(
      /occupied now/,
    );
    expect(
      reportBlockedText("104", { status: "out_of_order", outOfOrderNote: "Electrical: no light" }),
    ).toBe("Room 104 is already out of order: Electrical: no light");
    expect(reportBlockedText("104", undefined)).toBe("Room 104 is no longer in use.");
  });
});
