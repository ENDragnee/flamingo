import { describe, expect, it, vi } from "vitest";
import {
  BufferedAuditSink,
  captureMutation,
  createAuditService,
  createRedactor,
  diffAuditValues,
  type AuditEvent,
  type AuditSink,
} from "./index";

type Action = "staff.created" | "staff.updated" | "auth.sign-in-failed";
type Entity = "staff" | "session";
type FakeTx = { written: AuditEvent[] };

function setup(overrides: { sink?: AuditSink<Action, Entity> } = {}) {
  const immediate: AuditEvent[] = [];
  const sink: AuditSink<Action, Entity> = overrides.sink ?? {
    record: async (event) => {
      immediate.push(event);
    },
  };
  const audit = createAuditService<FakeTx, Action, Entity>({
    transactionalSink: { record: async (tx, event) => void tx.written.push(event) },
    sink,
    buffer: { batchSize: 10, flushIntervalMs: 60_000, maxBufferedEvents: 3 },
    redactKeys: ["idNumber"],
  });
  return { audit, immediate };
}

describe("createRedactor", () => {
  it("hides secrets and the app's own keys at any depth", () => {
    const redact = createRedactor(["idNumber"]);
    expect(
      redact({
        name: "Abebe",
        passwordHash: "x",
        guest: { IDNUMBER: "123", list: [{ apiKey: "k" }] },
      }),
    ).toEqual({
      name: "Abebe",
      passwordHash: "[REDACTED]",
      guest: { IDNUMBER: "[REDACTED]", list: [{ apiKey: "[REDACTED]" }] },
    });
    expect(redact(undefined)).toBeNull();
  });
});

describe("createAuditService", () => {
  it("writes a transactional entry through the caller's transaction, redacted and complete", async () => {
    const { audit } = setup();
    const tx: FakeTx = { written: [] };
    await audit.inTransaction(tx, {
      action: "staff.updated",
      target: { type: "staff", id: "s1" },
      actor: { id: "a1", label: "Admin" },
      before: { name: "Abe", role: "waiter", idNumber: "9" },
      after: { name: "Abe", role: "cashier", idNumber: "9" },
      reason: "promoted",
    });
    expect(tx.written).toHaveLength(1);
    expect(tx.written[0]).toMatchObject({
      action: "staff.updated",
      delivery: "transactional",
      category: "mutation",
      outcome: "success",
      actor: { id: "a1", label: "Admin", type: "user" },
      target: { type: "staff", id: "s1", label: null },
      before: { idNumber: "[REDACTED]" },
      changedFields: ["role"],
      reason: "promoted",
    });
  });

  it("refuses a transactional entry without its transaction", async () => {
    const { audit } = setup();
    await expect(
      audit.record({
        action: "staff.created",
        target: { type: "staff" },
        delivery: "transactional",
      }),
    ).rejects.toThrow(/inTransaction/);
  });

  it("writes immediate entries at once and buffered ones on flush", async () => {
    const { audit, immediate } = setup();
    await audit.record({ action: "staff.created", target: { type: "staff", id: "s2" } });
    expect(immediate.map((e) => e.delivery)).toEqual(["immediate"]);

    await audit.record({
      action: "auth.sign-in-failed",
      target: { type: "session" },
      actor: { label: "who@example.com" },
      category: "security",
      outcome: "denied",
      delivery: "buffered",
    });
    expect(audit.pendingCount()).toBe(1);
    expect(immediate).toHaveLength(1);
    await audit.flush();
    expect(audit.pendingCount()).toBe(0);
    expect(immediate[1]).toMatchObject({
      delivery: "buffered",
      actor: { id: null, type: "system" },
    });
    await audit.shutdown();
  });

  it("reports a best-effort failure instead of throwing", async () => {
    const onBestEffortError = vi.fn();
    const audit = createAuditService<FakeTx, Action, Entity>({
      transactionalSink: { record: async () => {} },
      sink: { record: async () => Promise.reject(new Error("db down")) },
      buffer: { batchSize: 10, flushIntervalMs: 60_000, maxBufferedEvents: 10 },
      onBestEffortError,
    });
    await expect(
      audit.recordBestEffort({ action: "staff.created", target: { type: "staff" } }),
    ).resolves.toBeUndefined();
    expect(onBestEffortError).toHaveBeenCalledOnce();
    await audit.shutdown();
  });
});

describe("BufferedAuditSink", () => {
  const event = (n: number) => ({ action: `a${n}` }) as unknown as AuditEvent;

  it("drops the incoming event when full and counts it", () => {
    const onDropped = vi.fn();
    const buffer = new BufferedAuditSink({
      sink: { record: async () => {} },
      batchSize: 100,
      flushIntervalMs: 60_000,
      maxBufferedEvents: 2,
      onDropped,
    });
    buffer.record(event(1));
    buffer.record(event(2));
    buffer.record(event(3));
    expect(buffer.pendingCount).toBe(2);
    expect(onDropped).toHaveBeenCalledWith([event(3)], "buffer-full");
  });

  it("retries a failed batch one by one and drops only what still fails", async () => {
    const written: string[] = [];
    const onDropped = vi.fn();
    const buffer = new BufferedAuditSink({
      sink: {
        recordMany: async () => Promise.reject(new Error("batch failed")),
        record: async (e) => {
          if (e.action === "a2") throw new Error("bad row");
          written.push(e.action);
        },
      },
      batchSize: 100,
      flushIntervalMs: 60_000,
      maxBufferedEvents: 10,
      onDropped,
    });
    [1, 2, 3].forEach((n) => buffer.record(event(n)));
    await buffer.flush();
    expect(written).toEqual(["a1", "a3"]);
    expect(onDropped).toHaveBeenCalledWith([event(2)], "delivery-failed");
  });

  it("writes events recorded during a flush in the same shutdown", async () => {
    const written: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const buffer = new BufferedAuditSink({
      sink: {
        record: async (e) => {
          if (e.action === "a1") await gate;
          written.push(e.action);
        },
      },
      batchSize: 100,
      flushIntervalMs: 60_000,
      maxBufferedEvents: 10,
    });
    buffer.record(event(1));
    const first = buffer.flush();
    buffer.record(event(2));
    const done = buffer.shutdown();
    release();
    await Promise.all([first, done]);
    expect(written).toEqual(["a1", "a2"]);
  });
});

describe("captureMutation", () => {
  it("names the action after the entity and clears the side that does not exist", () => {
    expect(
      captureMutation<Action, Entity>({
        target: { type: "staff", id: "s1" },
        operation: "created",
        after: { a: 1 },
        before: { a: 0 },
      }),
    ).toMatchObject({
      action: "staff.created",
      before: null,
      after: { a: 1 },
      category: "mutation",
    });
  });
});

describe("diffAuditValues", () => {
  it("lists nested changes by path", () => {
    expect(
      diffAuditValues(
        { price: 100, meta: { tag: "a" } },
        { price: 120, meta: { tag: "b" }, extra: 1 },
      ).changes,
    ).toEqual([
      { path: "price", before: 100, after: 120, kind: "changed" },
      { path: "meta.tag", before: "a", after: "b", kind: "changed" },
      { path: "extra", before: null, after: 1, kind: "added" },
    ]);
  });
});
