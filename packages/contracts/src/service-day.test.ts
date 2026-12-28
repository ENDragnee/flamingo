import { describe, expect, it } from "vitest";
import {
  addDraftItemSchema,
  openDaySchema,
  openTabSchema,
  realtimeEventSchema,
  rejectRoundSchema,
  TABLE_STATUSES,
} from "./index";

/** EPIC-03 contracts (FEATURE-0301, task 1.4). */
const SERVE = "0190a7d0-0000-7000-8000-000000000001";

describe("rejecting a round", () => {
  it('needs a note for "Other" only', () => {
    expect(rejectRoundSchema.safeParse({ reason: "item_unavailable" }).success).toBe(true);
    const other = rejectRoundSchema.safeParse({ reason: "other", note: "  " });
    expect(other.success).toBe(false);
    expect(other.error?.issues[0]).toMatchObject({ path: ["note"], message: "Say what is wrong" });
    expect(rejectRoundSchema.safeParse({ reason: "other", note: "No ice left" }).success).toBe(
      true,
    );
  });
});

describe("drafts and tabs", () => {
  it("take a positive whole quantity", () => {
    expect(addDraftItemSchema.safeParse({ serveId: SERVE, quantity: 2 }).success).toBe(true);
    for (const quantity of [0, -1, 1.5]) {
      expect(addDraftItemSchema.safeParse({ serveId: SERVE, quantity }).success).toBe(false);
    }
  });

  it("need a guest name for a tab", () => {
    expect(openTabSchema.safeParse({ tabName: "  " }).success).toBe(false);
    expect(openTabSchema.parse({ tabName: " Abebe " })).toEqual({ tabName: "Abebe" });
  });
});

describe("opening the day", () => {
  it("takes a float of zero or more whole santim", () => {
    expect(openDaySchema.safeParse({ openingFloat: 0 }).success).toBe(true);
    expect(openDaySchema.safeParse({ openingFloat: 500_000 }).success).toBe(true);
    expect(openDaySchema.safeParse({ openingFloat: -1 }).success).toBe(false);
    expect(openDaySchema.safeParse({ openingFloat: 10.5 }).success).toBe(false);
  });
});

describe("the table board", () => {
  it("lists statuses most urgent first (D8)", () => {
    expect(TABLE_STATUSES).toEqual([
      "ready_to_serve",
      "sent_back",
      "awaiting_cashier",
      "preparing",
      "not_sent",
      "seated",
    ]);
  });
});

describe("live updates", () => {
  it("carry table service changes as signals (D9)", () => {
    const types = [
      "bill.changed",
      "round.changed",
      "ticket.changed",
      "call.changed",
      "day.changed",
      "notification.changed",
    ];
    for (const type of types) {
      expect(realtimeEventSchema.parse({ type, id: SERVE })).toEqual({ type, id: SERVE });
    }
  });
});
