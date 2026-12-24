import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryRealtime } from "./memory";
import type { ConnectionState } from "./port";
import { createSseSubscriber, type EventSourceLike, type NetworkEvents } from "./sse-browser";
import { createSseRealtime, type SignalBus } from "./sse-server";

type Topic = "staff" | "cashier";
interface Event {
  type: string;
  id: string;
}

const SECRET = "a test secret that is long enough to sign";

function memoryBus(): SignalBus<Topic, Event> {
  const memory = createMemoryRealtime<Topic, Event>();
  return {
    publish: (topic, event) => memory.publish(topic, event),
    subscribe: (topic, onEvent) => memory.subscribe([topic], (_topic, event) => onEvent(event)),
  };
}

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, text: string) {
  const decoder = new TextDecoder();
  let seen = "";
  while (!seen.includes(text)) {
    const { value, done } = await reader.read();
    if (done) break;
    seen += decoder.decode(value);
  }
  return seen;
}

describe("createSseRealtime", () => {
  it("issues listen-only tokens it can verify, and refuses forged and expired ones", async () => {
    let now = 1_000;
    const sse = createSseRealtime<Topic, Event>({
      bus: memoryBus(),
      secret: SECRET,
      tokenTtlMs: 60_000,
      now: () => now,
    });
    const issued = await sse.issue({ clientId: "u1", topics: ["staff", "staff"] });
    expect(issued).toMatchObject({ transport: "sse", clientId: "u1", expires: 61_000 });
    expect(JSON.parse(issued.capability)).toEqual({ staff: ["subscribe"] });
    expect(sse.verify(issued.token)).toEqual({ clientId: "u1", topics: ["staff"] });

    const [body, mac] = issued.token.split(".");
    const widened = Buffer.from(JSON.stringify({ c: "u1", t: ["cashier"], e: 61_000 })).toString(
      "base64url",
    );
    expect(sse.verify(`${widened}.${mac}`)).toBeNull();
    expect(sse.verify(`${body}.x${mac}`)).toBeNull();
    expect(sse.verify("nonsense")).toBeNull();

    now = 61_000;
    expect(sse.verify(issued.token)).toBeNull();
    const refused = await sse.stream(issued.token, new AbortController().signal);
    expect(refused.status).toBe(401);
  });

  it("streams the token's topics only, until the request is aborted", async () => {
    const bus = memoryBus();
    const sse = createSseRealtime<Topic, Event>({ bus, secret: SECRET, tokenTtlMs: 60_000 });
    const { token } = await sse.issue({ clientId: "u1", topics: ["staff"] });
    const abort = new AbortController();
    const response = await sse.stream(token, abort.signal);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.headers.get("cache-control")).toContain("no-transform");
    const reader = response.body!.getReader();

    expect(await readUntil(reader, "event: ready")).toContain("event: ready");
    await sse.publish("cashier", { type: "round.changed", id: "r1" });
    await sse.publish("staff", { type: "staff.changed", id: "s1" });
    const data = await readUntil(reader, "staff.changed");
    expect(data).toContain('data: {"topic":"staff","event":{"type":"staff.changed","id":"s1"}}');
    expect(data).not.toContain("cashier");

    abort.abort();
    expect((await reader.read()).done).toBe(true);
  });

  it("refuses a short secret", () => {
    expect(() =>
      createSseRealtime<Topic, Event>({ bus: memoryBus(), secret: "short", tokenTtlMs: 1 }),
    ).toThrow();
  });
});

class FakeSource implements EventSourceLike {
  static all: FakeSource[] = [];
  listeners = new Map<string, ((event: { data?: unknown }) => void)[]>();
  closed = false;
  constructor(readonly url: string) {
    FakeSource.all.push(this);
  }
  addEventListener(type: string, listener: (event: { data?: unknown }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string, data?: unknown) {
    for (const listener of this.listeners.get(type) ?? []) listener({ data });
  }
  close() {
    this.closed = true;
  }
}

class FakeNetwork implements NetworkEvents {
  listeners = new Map<string, () => void>();
  addEventListener(type: "online" | "offline", listener: () => void) {
    this.listeners.set(type, listener);
  }
  removeEventListener(type: "online" | "offline") {
    this.listeners.delete(type);
  }
}

describe("createSseSubscriber", () => {
  afterEach(() => {
    FakeSource.all = [];
    vi.useRealTimers();
  });

  it("reports connected on ready, relays wanted topics, and reconnects with a new token", async () => {
    vi.useFakeTimers();
    let tokens = 0;
    const subscriber = createSseSubscriber<Topic, Event>({
      token: async () => `t${++tokens}`,
      streamUrl: "/api/realtime/stream",
      connect: (url) => new FakeSource(url),
      retryDelaysMs: [500],
    });
    const states: ConnectionState[] = [];
    const events: string[] = [];
    const stop = subscriber.subscribe(
      ["staff"],
      (topic, event) => events.push(`${topic}:${event.id}`),
      (state) => states.push(state),
    );
    await vi.waitFor(() => expect(FakeSource.all).toHaveLength(1));
    const first = FakeSource.all[0]!;
    expect(first.url).toBe("/api/realtime/stream?token=t1");
    first.emit("ready");
    first.emit("message", JSON.stringify({ topic: "cashier", event: { type: "x", id: "c" } }));
    first.emit("message", JSON.stringify({ topic: "staff", event: { type: "x", id: "s" } }));
    expect(events).toEqual(["staff:s"]);

    first.emit("error");
    expect(first.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    const second = FakeSource.all[1]!;
    expect(second.url).toBe("/api/realtime/stream?token=t2");
    second.emit("ready");
    expect(states).toEqual(["connecting", "connected", "disconnected", "connected"]);

    stop();
    expect(second.closed).toBe(true);
  });

  it("goes offline at once and reconnects when the network returns", async () => {
    const network = new FakeNetwork();
    const subscriber = createSseSubscriber<Topic, Event>({
      token: async () => "t",
      streamUrl: "/s",
      connect: (url) => new FakeSource(url),
      network,
    });
    const states: ConnectionState[] = [];
    subscriber.subscribe(
      ["staff"],
      () => {},
      (state) => states.push(state),
    );
    await vi.waitFor(() => expect(FakeSource.all).toHaveLength(1));
    FakeSource.all[0]!.emit("ready");

    network.listeners.get("offline")!();
    expect(FakeSource.all[0]!.closed).toBe(true);
    network.listeners.get("online")!();
    await vi.waitFor(() => expect(FakeSource.all).toHaveLength(2));
    FakeSource.all[1]!.emit("ready");
    expect(states).toEqual(["connecting", "connected", "disconnected", "connected"]);
  });
});
