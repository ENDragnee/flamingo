import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { approvedRound, MOJITO, roundOf, TIBS } from "../testing/bill-api";
import { readyTickets, roundStatus, sendProblemOf, wayBack } from "./bills";

describe("wayBack", () => {
  it("is the floor for waiters and the bar for bartenders", () => {
    expect(wayBack(["/floor"]).path).toBe("/floor");
    expect(wayBack(["/station/bar"]).path).toBe("/station/bar");
    expect(wayBack(["/admin/staff", "/floor", "/station/bar"]).path).toBe("/floor");
    expect(wayBack([]).path).toBe("/start");
  });
});

describe("sendProblemOf", () => {
  it("is nothing for a refusal that names no lines", () => {
    expect(sendProblemOf(new Error("offline"))).toBeNull();
    expect(sendProblemOf(new ApiError(409, "conflict", "This bill is closed"))).toBeNull();
    const paying = new ApiError(409, "conflict", "Paying", { reason: "bill_paying" });
    expect(sendProblemOf(paying)).toBeNull();
  });
});

describe("roundStatus", () => {
  it.each([
    ["ready", "queued", "Ready to serve"],
    ["served", "queued", "Preparing"],
    ["served", "ready", "Ready to serve"],
    ["served", "cancelled", "Cancelled"],
  ] as const)("of tickets %s and %s is %s", (bar, kitchen, label) => {
    const round = approvedRound(1, [
      [MOJITO, bar],
      [TIBS, kitchen],
    ]);
    expect(roundStatus(round).label).toBe(label);
  });

  it("is its own before approval and once it is served", () => {
    expect(roundStatus(roundOf(1, "pending", [])).label).toBe("Awaiting cashier");
    expect(roundStatus({ ...approvedRound(1, [[TIBS, "served"]]), status: "served" }).label).toBe(
      "Served",
    );
  });
});

describe("readyTickets", () => {
  it("has the longest waiting first, whichever round it is of", () => {
    const [older, newer] = [
      approvedRound(1, [[MOJITO, "ready"]]),
      approvedRound(2, [
        [TIBS, "ready"],
        [MOJITO, "queued"],
      ]),
    ];
    older.tickets[0]!.readyAt = "2026-12-30T10:05:00.000Z";
    newer.tickets[0]!.readyAt = "2026-12-30T10:00:00.000Z";
    const labels = readyTickets({ rounds: [older, newer] }).map(({ ticket }) => ticket.label);
    expect(labels).toEqual(["K-2", "B-1"]);
  });
});
