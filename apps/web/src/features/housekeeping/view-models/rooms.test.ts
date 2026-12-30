import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { lastChangeText, stepRefusalOf, waitingText } from "./rooms";

const NOW = Date.parse("2026-12-30T12:00:00.000Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

describe("waitingText", () => {
  it("counts the arrivals of a type", () => {
    const roomType = { id: "type-1", name: "Deluxe Double" };
    expect(waitingText({ roomType, count: 2 })).toBe("2 Deluxe Double arrivals waiting for a room");
    expect(waitingText({ roomType, count: 1 })).toBe("1 Deluxe Double arrival waiting for a room");
  });
});

describe("lastChangeText", () => {
  const text = (status: "ready" | "out_of_order" | "dirty", minutes: number) =>
    lastChangeText({ status, lastChange: { at: ago(minutes), by: "Hana" } }, NOW);

  it("says who and when, in days once it is that long", () => {
    expect(text("ready", 5)).toBe("Cleaned by Hana, 5 min ago");
    expect(text("dirty", 23 * 60)).toBe("Changed by Hana, 23 h ago");
    expect(text("out_of_order", 24 * 60)).toBe("Reported by Hana, 1 day ago");
    expect(text("out_of_order", 3 * 24 * 60 + 5)).toBe("Reported by Hana, 3 days ago");
  });

  it("follows a device clock behind the server's", () => {
    expect(text("ready", -2)).toBe("Cleaned by Hana, just now");
  });

  it("says nothing of a room that never changed", () => {
    expect(lastChangeText({ status: "ready", lastChange: null }, NOW)).toBeNull();
  });
});

describe("stepRefusalOf", () => {
  const refused = (code: "conflict" | "record_changed" | "not_found", reason?: string) =>
    stepRefusalOf(new ApiError(409, code, "The server's words", { reason }), "104").message;

  it("says each refusal in plain words", () => {
    expect(refused("record_changed")).toMatch(/^Room 104 was changed meanwhile/);
    expect(refused("not_found")).toBe("Room 104 is no longer in use.");
    expect(refused("conflict", "not_allowed_now")).toMatch(/^That is not the next step for room/);
    expect(refused("conflict", "room_occupied")).toBe(
      "Room 104 is occupied now, so it can't be taken out of order.",
    );
  });
});
