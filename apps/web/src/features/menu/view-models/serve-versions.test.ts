import { describe, expect, it } from "vitest";
import { createServeVersions } from "./serve-versions";

describe("createServeVersions", () => {
  it("follows the form's own saves, one after another", () => {
    const versions = createServeVersions();
    versions.moved("single", 3, 4);
    versions.moved("single", 4, 5);
    expect(versions.latest("single", 3)).toBe(5);
    expect(versions.latest("single", 5)).toBe(5);
    expect(versions.latest("double", 3)).toBe(3);
  });

  it("does not follow a version that someone else moved on from", () => {
    const versions = createServeVersions();
    // Someone else took it from 3 to 4; this form's save started at 4.
    versions.moved("single", 4, 5);
    expect(versions.latest("single", 3)).toBe(3);
  });
});
