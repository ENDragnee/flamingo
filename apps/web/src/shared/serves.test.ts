import { expect, it } from "vitest";
import { lineName } from "./serves";

it("names the serve only when it says something", () => {
  expect(lineName({ itemName: "St. George", serveName: "Regular" })).toBe("St. George");
  expect(lineName({ itemName: "Tej", serveName: "Bottle" })).toBe("Tej, Bottle");
});
