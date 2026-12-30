import { expect, it } from "vitest";
import { DOUBLE, freeOf, refOf, TWIN } from "../testing/front-desk-api";
import { chargedNowText, readStayChange, readyRooms, remainingNights } from "./stay-change";

const day = { currentNight: "2026-12-29" };
const stay = {
  checkInDate: "2026-12-28",
  checkOutDate: "2026-12-31",
  room: refOf("104"),
  roomType: DOUBLE,
  version: 1,
};
const twin = { ...refOf("201"), roomType: TWIN };
const draft = { checkOutDate: "2026-12-31", room: null, rate: null, reason: "" };

it("needs the room from the night in progress, or from the first night", () => {
  expect(remainingNights(stay, "2026-12-31", day)).toEqual({
    from: "2026-12-29",
    to: "2026-12-31",
  });
  // Checked in before the check-out time: the first night is still to come.
  expect(remainingNights({ checkInDate: "2026-12-30" }, "2026-12-31", day)?.from).toBe(
    "2026-12-30",
  );
  expect(remainingNights(stay, "2026-12-29", day)).toBeNull();
  expect(remainingNights(stay, "", day)).toBeNull();
  expect(remainingNights(stay, "2027-03-01", day)).toBeNull();
});

it("leaves out rooms that are not ready, the guest's own and those of a full type", () => {
  const types = [
    freeOf({ freeRooms: ["104", "106"].map((n) => ({ ...refOf(n), status: "ready" as const })) }),
    freeOf({ roomType: TWIN, freeRooms: [{ ...refOf("201"), status: "ready" }] }),
  ].map((type, index) => ({
    ...type,
    nights: [{ date: "2026-12-30", free: index === 0 ? 0 : 1 }],
  }));
  const own = { roomId: refOf("104").id, typeId: DOUBLE.id };
  expect(readyRooms(types, own).map(({ number }) => number)).toEqual(["106", "201"]);
  expect(readyRooms(types, { ...own, typeId: TWIN.id }).map(({ number }) => number)).toEqual([
    "201",
  ]);
});

it("reads a departure, a move or both, and what is missing", () => {
  expect(readStayChange(draft, stay, day)).toEqual({ change: null });
  expect(readStayChange({ ...draft, checkOutDate: "2026-12-30" }, stay, day).change).toEqual({
    kind: "departure",
    body: { checkOutDate: "2026-12-30", version: 1 },
  });
  expect(readStayChange({ ...draft, room: twin }, stay, day).problems).toEqual({
    rate: "Choose the rate",
  });
  expect(
    readStayChange({ ...draft, room: twin, rate: "new", checkOutDate: "2027-01-01" }, stay, day)
      .change,
  ).toEqual({
    kind: "move",
    body: { roomId: twin.id, rate: "new", checkOutDate: "2027-01-01", version: 1 },
  });
  const wrong = (checkOutDate: string) =>
    readStayChange({ ...draft, checkOutDate }, stay, day).problems?.["checkOutDate"];
  expect(wrong("")).toBe("Choose a date");
  expect(wrong("2026-12-29")).toBe("Choose a date after Tue 29 Dec");
  expect(wrong("2027-02-27")).toBe("A stay is at most 60 nights");
  expect(wrong("2027-02-26")).toBeUndefined();
});

it("charges only an overdue guest at once, for the nights begun since", () => {
  const overdue = { ...stay, checkOutDate: "2026-12-28" };
  expect(chargedNowText("2026-12-31", stay, day)).toBeNull();
  expect(chargedNowText("2026-12-29", overdue, day)).toBeNull();
  expect(chargedNowText("2026-12-30", overdue, day)).toBe(
    "The nights of Mon 28 Dec to Tue 29 Dec will be charged at once.",
  );
});
