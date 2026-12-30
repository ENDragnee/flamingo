import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { closedText, voidedText, voidEffects, voidRefusalOf } from "./void";

describe("voidEffects and voidedText", () => {
  it("speak of the table, or of the tab", () => {
    expect(voidEffects("table")).toContain("Its table is free for other guests.");
    expect(voidEffects("tab")).toContain("The tab is closed.");
    expect(voidedText("table", "T4")).toBe("Bill voided. T4 is free.");
    expect(voidedText("tab", "Yonas")).toBe("Bill voided. The tab Yonas is closed.");
  });
});

describe("closedText", () => {
  it("says what became of a bill that is no longer open", () => {
    expect(closedText("open")).toBeNull();
    expect(closedText("paid")).toBe("This bill is paid and closed.");
    expect(closedText("voided")).toBe("This bill was voided.");
  });
});

describe("voidRefusalOf", () => {
  const refused = (status: number, code: string, message: string) =>
    voidRefusalOf(new ApiError(status, code, message)).message;

  it("keeps the API's words for a rule", () => {
    const message = "This bill has a payment, so it cannot be voided";
    expect(refused(409, "conflict", message)).toBe(message);
  });

  it("says that a lost race closed the bill", () => {
    expect(refused(409, "record_changed", "Changed")).toBe("This bill was already closed.");
  });

  it("does not claim that a void without an answer failed", () => {
    expect(voidRefusalOf(new TypeError("Failed to fetch")).message).toMatch(/^No answer came/);
  });
});
