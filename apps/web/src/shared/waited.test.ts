import { describe, expect, it } from "vitest";
import { openFor, waitedFor } from "./waited";

const since = "2026-12-29T18:00:00.000Z";

describe("waitedFor", () => {
  it.each([
    [-1, "just now"],
    [0, "just now"],
    [1, "1 min ago"],
    [59, "59 min ago"],
    [60, "1 h ago"],
    [80, "1 h 20 min ago"],
  ])("after %i minutes reads %j", (minutes, text) => {
    expect(waitedFor(since, Date.parse(since) + minutes * 60_000)).toBe(text);
  });
});

describe("openFor", () => {
  it.each([
    [0, "just opened"],
    [5, "open for 5 min"],
    [5 * 60, "open for 5 h"],
    [5 * 60 + 20, "open for 5 h 20 min"],
  ])("after %i minutes reads %j", (minutes, text) => {
    expect(openFor(since, Date.parse(since) + minutes * 60_000)).toBe(text);
  });
});
