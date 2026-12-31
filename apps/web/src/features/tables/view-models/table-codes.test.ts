import { describe, expect, it } from "vitest";
import { cannotTell, whatHappened, type CodeState } from "./table-codes";

const before: CodeState = {
  id: "1",
  label: "V1",
  issuedAt: "2026-12-30T10:00:00.000Z",
  version: 3,
};
const edited: CodeState = { ...before, version: 4 };
const renewed: CodeState = { ...edited, issuedAt: "2026-12-30T10:05:00.000Z" };

describe("whatHappened", () => {
  it("knows from the issue time whether an unanswered replacement went through", () => {
    expect(whatHappened(before, renewed, "unanswered")).toMatchObject({
      kind: "known",
      good: true,
      text: expect.stringContaining("V1 has a new code"),
    });
    expect(whatHappened(before, before, "unanswered")).toMatchObject({
      good: false,
      text: expect.stringContaining("was not replaced"),
    });
    // An edit alone gives a new version, not a new code.
    expect(whatHappened(before, edited, "unanswered")).toMatchObject({ good: false });
  });

  it("tells someone else's new code from their other changes", () => {
    expect(whatHappened(before, renewed, "changed")).toMatchObject({
      good: false,
      text: expect.stringContaining("Someone else has just replaced the code for V1"),
      now: renewed,
    });
    expect(whatHappened(before, edited, "changed")).toMatchObject({
      text: expect.stringContaining("The printed one still works"),
      now: edited,
    });
  });

  it("says when the table is gone", () => {
    expect(whatHappened(before, undefined, "changed")).toEqual({
      kind: "removed",
      text: "Table V1 has been removed, so its code no longer works.",
    });
  });
});

it("claims nothing while the codes cannot be read", () => {
  expect(cannotTell(before, "unanswered").text).toContain("can't tell whether the code for V1");
});
