import { describe, expect, it } from "vitest";
import { stayText } from "./inn-words";

describe("stayText", () => {
  it("gives the venue's dates as they stand", () => {
    expect(stayText({ checkInDate: "2026-12-12", checkOutDate: "2026-12-14" })).toBe(
      "Sat 12 Dec to Mon 14 Dec",
    );
  });
});
