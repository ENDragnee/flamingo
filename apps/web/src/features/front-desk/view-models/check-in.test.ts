import { ApiError } from "@waldo/api-client";
import { expect, it } from "vitest";
import { checkInRefusalText, NO_ID, readId, startsNow } from "./check-in";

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
