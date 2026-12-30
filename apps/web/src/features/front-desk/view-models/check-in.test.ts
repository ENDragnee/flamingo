import { ApiError } from "@waldo/api-client";
import { expect, it } from "vitest";
import {
  checkInRefusalOf,
  checkInRefusalText,
  lateArrivalText,
  NO_ID,
  readId,
  roomNoticeOf,
  startsNow,
} from "./check-in";

it("needs the document and its number", () => {
  expect(readId(NO_ID).problems).toEqual({
    idDocumentType: "Choose the ID document",
    idNumber: "Enter the ID number",
  });
  expect(readId({ idDocumentType: "passport", idNumber: " EP1 " }).document).toEqual({
    idDocumentType: "passport",
    idNumber: "EP1",
  });
});

it("checks in a stay of the night in progress or from today, not a later one", () => {
  // Before the check-out time the night of the 29th is still in progress.
  const board = { today: "2026-12-30", currentNight: "2026-12-29" };
  const stay = (checkInDate: string, checkOutDate: string) =>
    startsNow({ checkInDate, checkOutDate }, board);
  expect(stay("2026-12-29", "2026-12-30")).toBe(true);
  expect(stay("2026-12-30", "2026-12-31")).toBe(true);
  expect(stay("2026-12-31", "2027-01-01")).toBe(false);
  expect(stay("2026-12-28", "2026-12-29")).toBe(false);
  expect(stay("", "2026-12-31")).toBe(false);
});

it("says why a check-in was refused in the API's words", () => {
  const notReady = new ApiError(409, "conflict", "Room is not ready", { reason: "room_not_ready" });
  expect(checkInRefusalText(notReady)).toBe("Room is not ready");
  const fields = [{ field: "roomId", messages: ["Choose a Twin room"] }];
  expect(checkInRefusalText(new ApiError(422, "validation", "No", { fields }))).toBe(
    "Choose a Twin room",
  );
});

it("says which nights a late arrival is not charged for, by the night in progress", () => {
  const text = (checkInDate: string, currentNight: string) =>
    lateArrivalText(
      { checkInDate, checkOutDate: "2027-01-02" },
      { today: "2026-12-30", currentNight },
    );
  // Before the check-out time the night of the 29th is still in progress.
  expect(text("2026-12-29", "2026-12-29")).toBeNull();
  expect(text("2026-12-30", "2026-12-29")).toBeNull();
  expect(text("2026-12-29", "2026-12-30")).toBe(
    "The guest was booked from Tue 29 Dec. The stay will start on Wed 30 Dec instead. The night of Tue 29 Dec is not charged.",
  );
  expect(text("2027-01-01", "2026-12-30")).toBeNull();
});

it("tells a room that is not ready from one that is not free", () => {
  const notice = (rooms: Parameters<typeof roomNoticeOf>[0]["rooms"], wanted = true) =>
    roomNoticeOf({
      wanted: wanted ? { id: "a", number: "104" } : null,
      rooms,
      board: { rooms: [] },
      typeName: "Twin",
    });
  const ready = { id: "b", number: "106", status: "ready" } as const;
  expect(notice([ready], false)).toBeNull();
  expect(notice([{ ...ready, status: "cleaning" }], false)?.text).toMatch(/^No Twin is ready yet/);
  expect(notice([{ id: "a", number: "104", status: "occupied" }, ready])?.text).toBe(
    "Room 104 still has a guest in it. Choose another ready room, or wait for this one.",
  );
  expect(notice([ready])?.title).toBe("Room 104 is not free for this stay.");
  expect(notice([])?.title).toBe("No room is free.");
});

it("puts a refusal about the room at the room, with its status and note", () => {
  const refusal = (details: object, readyNow = false) =>
    checkInRefusalOf(new ApiError(409, "conflict", "Room is not ready", details), {
      booking: { checkInDate: "2026-12-30", checkOutDate: "2027-01-01" },
      room: { number: "104" },
      readyNow,
    }).fields["readyRoom"];
  const broken = { reason: "room_not_ready", status: "out_of_order", note: "Leak" };
  expect(refusal(broken)).toMatch(/^Room is not ready\. Room 104 is out of order: Leak\./);
  expect(refusal(broken, true)).toMatch(/it is now/);
  expect(refusal({ fields: [{ field: "roomId", messages: ["Choose a Twin room"] }] })).toBe(
    "Choose a Twin room",
  );
});
