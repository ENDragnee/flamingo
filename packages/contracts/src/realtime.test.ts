import { describe, expect, it } from "vitest";
import { realtimeEventSchema, signalFor, userTopic, type RealtimeEvent } from "./index";

const ID = "01a2b27b-d1c1-76b7-afe7-1e3dbf637630";
const notification = {
  id: ID,
  kind: "ticket_ready",
  title: "Table 5: K-104 is ready for pickup",
  body: null,
  href: "/floor/bills/b1",
  createdAt: "2026-12-26T18:00:00.000Z",
} as const;

describe("user-topic payloads", () => {
  it("lets notification.changed carry the notification or a dismissal", () => {
    const written = { type: "notification.changed", id: ID, notification } as const;
    expect(realtimeEventSchema.parse(written)).toEqual(written);
    const dismissed = { type: "notification.changed", id: ID, dismissed: true } as const;
    expect(realtimeEventSchema.parse(dismissed)).toEqual(dismissed);
    expect(realtimeEventSchema.parse({ type: "notification.changed", id: ID })).toEqual({
      type: "notification.changed",
      id: ID,
    });
  });

  it("keeps the data on a person's own topic, and only { type, id } on a shared one", () => {
    const event: RealtimeEvent = { type: "notification.changed", id: ID, notification };
    expect(signalFor(userTopic("u1"), event)).toEqual(event);
    for (const topic of ["floor", "cashier", "bar", "kitchen", "staff"] as const) {
      expect(signalFor(topic, event)).toEqual({ type: "notification.changed", id: ID });
    }
  });
});
