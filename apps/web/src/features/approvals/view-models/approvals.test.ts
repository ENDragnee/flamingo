import { describe, expect, it } from "vitest";
import { roundItem } from "../testing/approvals-api";
import { destination, lineName, readRejection, waitedFor } from "./approvals";

describe("readRejection", () => {
  it("needs a reason", () => {
    expect(readRejection(null, "")).toEqual({ problems: { reason: "Choose a reason" } });
  });

  it("needs a note for Other, and trims it", () => {
    expect(readRejection("other", "  ")).toEqual({ problems: { note: "Say what is wrong" } });
    expect(readRejection("other", " Guest left ")).toEqual({
      body: { reason: "other", note: "Guest left" },
    });
  });

  it("leaves out a note typed before another reason was chosen", () => {
    expect(readRejection("wrong_table", "Guest left")).toEqual({
      body: { reason: "wrong_table" },
    });
  });
});

describe("waitedFor", () => {
  const sentAt = "2026-12-29T18:00:00.000Z";
  it.each([
    [-1, "just now"],
    [0, "just now"],
    [1, "1 min ago"],
    [59, "59 min ago"],
    [60, "1 h ago"],
    [80, "1 h 20 min ago"],
  ])("after %i minutes reads %j", (minutes, text) => {
    expect(waitedFor(sentAt, Date.parse(sentAt) + minutes * 60_000)).toBe(text);
  });
});

it("names the stations a round goes to", () => {
  const [beer, tibs] = [roundItem(), roundItem({ station: "kitchen" })];
  expect(destination([beer])).toBe("the bar");
  expect(destination([tibs])).toBe("the kitchen");
  expect(destination([tibs, beer])).toBe("the bar and the kitchen");
});

it("names the serve only when it says something", () => {
  expect(lineName(roundItem())).toBe("St. George");
  expect(lineName(roundItem({ itemName: "Tej", serveName: "Bottle" }))).toBe("Tej, Bottle");
});
