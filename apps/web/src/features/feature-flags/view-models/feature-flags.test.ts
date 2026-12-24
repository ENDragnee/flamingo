import { ApiError, type FeatureFlag } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import {
  ALREADY_LISTED,
  CHANGED_ELSEWHERE,
  SAVE_FAILED,
  WINDOW_BACKWARDS,
  flagSummary,
  formFromFlag,
  formProblem,
  fromLocalInput,
  saveErrorMessage,
  subjectName,
  toLocalInput,
  updateFromForm,
  withTarget,
  withoutTarget,
} from "./feature-flags";

const unstored: FeatureFlag = {
  key: "stock",
  description: "Stock tracking",
  deploymentDefault: false,
  stored: null,
};

const stored: FeatureFlag = {
  ...unstored,
  stored: {
    enabled: true,
    defaultValue: false,
    startsAt: "2026-12-22T09:00:00.000Z",
    endsAt: null,
    targets: [{ targetType: "role", subjectId: "bartender", value: true }],
    version: 3,
  },
};

describe("formFromFlag and updateFromForm", () => {
  it("starts an unstored flag from the deployment default, with no targets", () => {
    expect(updateFromForm(formFromFlag(unstored))).toEqual({
      enabled: true,
      defaultValue: false,
      startsAt: null,
      endsAt: null,
      targets: [],
      version: null,
    });
  });

  it("sends a stored flag back as it was, with its version", () => {
    expect(updateFromForm(formFromFlag(stored))).toEqual({ ...stored.stored });
  });
});

describe("the window", () => {
  it("round-trips through the browser's local time", () => {
    const iso = "2026-12-22T09:30:00.000Z";
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
  });

  it("refuses an end that is not after the start", () => {
    const form = { ...formFromFlag(unstored), startsAt: "2026-12-22T10:00" };
    expect(formProblem({ ...form, endsAt: "2026-12-22T10:00" })).toBe(WINDOW_BACKWARDS);
    expect(formProblem({ ...form, endsAt: "2026-12-22T11:00" })).toBeNull();
    expect(formProblem({ ...form, endsAt: "" })).toBeNull();
  });
});

describe("targets", () => {
  const bartenders = { targetType: "role" as const, subjectId: "bartender", value: true };

  it("adds a role once and removes it again", () => {
    const added = withTarget([], bartenders);
    expect(added).toEqual([bartenders]);
    expect(withTarget(added as (typeof bartenders)[], { ...bartenders, value: false })).toBe(
      ALREADY_LISTED,
    );
    expect(withoutTarget([bartenders], "role", "bartender")).toEqual([]);
  });

  it("keeps a person and a role with the same id apart", () => {
    const person = { targetType: "user" as const, subjectId: "bartender", value: false };
    expect(withTarget([bartenders], person)).toEqual([bartenders, person]);
  });

  it("shows a target by name, or by its id when the name is not known", () => {
    const names = { roles: [{ id: "bartender", name: "Bartender" }], users: [] };
    expect(subjectName(bartenders, names)).toBe("Bartender");
    expect(subjectName({ ...bartenders, subjectId: "host" }, names)).toBe("host");
  });
});

describe("flagSummary", () => {
  it("says what the flag answers", () => {
    expect(flagSummary(unstored)).toBe("Off for everyone (the default)");
    expect(flagSummary(stored)).toBe("Off by default, 1 target, within a window");
    expect(flagSummary({ ...stored, stored: { ...stored.stored!, enabled: false } })).toBe(
      "Off for everyone",
    );
  });
});

describe("saveErrorMessage", () => {
  it("explains a version conflict and passes other refusals through", () => {
    expect(saveErrorMessage(new ApiError(409, "record_changed", "Changed"))).toBe(
      CHANGED_ELSEWHERE,
    );
    expect(saveErrorMessage(new ApiError(400, "validation", "Some fields are not valid"))).toBe(
      "Some fields are not valid",
    );
    expect(saveErrorMessage(new Error("boom"))).toBe(SAVE_FAILED);
  });
});
