import { describe, expect, it } from "vitest";
import { roundItem } from "../testing/approvals-api";
import { destination, readRejection } from "./approvals";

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

it("names the stations a round goes to", () => {
  const [beer, tibs] = [roundItem(), roundItem({ station: "kitchen" })];
  expect(destination([beer])).toBe("the bar");
  expect(destination([tibs])).toBe("the kitchen");
  expect(destination([tibs, beer])).toBe("the bar and the kitchen");
});
