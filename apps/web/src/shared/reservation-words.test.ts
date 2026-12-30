import { describe, expect, it } from "vitest";
import { partyText } from "./reservation-words";

describe("partyText", () => {
  it("counts one guest", () => {
    expect([1, 6].map(partyText)).toEqual(["1 guest", "6 guests"]);
  });
});
