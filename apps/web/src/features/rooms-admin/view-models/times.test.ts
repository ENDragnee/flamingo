import { describe, expect, it } from "vitest";
import { readTimes } from "./times";

describe("readTimes", () => {
  it("sends both times with the version read", () => {
    expect(readTimes({ checkInTime: "14:00", checkOutTime: "12:00" }, 7)).toEqual({
      body: { checkInTime: "14:00", checkOutTime: "12:00", version: 7 },
    });
  });

  it("names a time that is missing or not a time", () => {
    expect(readTimes({ checkInTime: "", checkOutTime: "24:00" }, 7).problems).toEqual({
      checkInTime: "Enter a time such as 14:00",
      checkOutTime: "Enter a time such as 11:00",
    });
  });
});
