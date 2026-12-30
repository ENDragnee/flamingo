import { describe, expect, it } from "vitest";
import { fileNameOf } from "./csv-download.client";

describe("fileNameOf", () => {
  it("reads the server's name", () => {
    expect(fileNameOf('attachment; filename="a-1.csv"', "flamingo.csv")).toBe("a-1.csv");
    expect(fileNameOf(null, "flamingo.csv")).toBe("flamingo.csv");
  });
});
