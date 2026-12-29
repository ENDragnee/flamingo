import { expect, it } from "vitest";
import { isLate } from "./tickets";

const approvedAt = "2026-12-29T18:00:00.000Z";

it.each([
  [14 * 60, false],
  [15 * 60, false],
  [15 * 60 + 1, true],
  [16 * 60, true],
])("after %i seconds of 15 minutes, late is %s", (seconds, late) => {
  expect(isLate({ approvedAt }, Date.parse(approvedAt) + seconds * 1000, 15)).toBe(late);
});
