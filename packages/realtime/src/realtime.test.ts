import { afterEach, describe, expect, it, vi } from "vitest";
import { connectionStateOf, createAblySubscriber, type AblyRealtimeLike } from "./ably-browser";
import { createAblyServer, type AblyRestLike } from "./ably-server";
import { createMemoryRealtime, listenOnlyCapability, reportingPublisher } from "./index";

type Topic = "staff" | "cashier" | "bar";
interface Event {
  type: "staff.changed" | "round.changed";
  id: string;
}

const staffChanged: Event = { type: "staff.changed", id: "a1" };

describe("memory realtime", () => {
  it("delivers a published event to a subscriber of its topic", async () => {
    const realtime = createMemoryRealtime<Topic, Event>();
    const received: [Topic, Event][] = [];
    realtime.subscribe(["staff"], (topic, event) => received.push([topic, event]));

    await realtime.publish("staff", staffChanged);

    expect(received).toEqual([["staff", staffChanged]]);
    expect(realtime.published).toEqual([{ topic: "staff", event: staffChanged }]);
  });

  it("does not deliver other topics, or after unsubscribing", async () => {
    const realtime = createMemoryRealtime<Topic, Event>();
    const onEvent = vi.fn();
    const unsubscribe = realtime.subscribe(["bar"], onEvent);

    await realtime.publish("cashier", { type: "round.changed", id: "r1" });
    unsubscribe();
    await realtime.publish("bar", { type: "round.changed", id: "r2" });

    expect(onEvent).not.toHaveBeenCalled();
  });

  it("reports the connection state, and delivers nothing while disconnected", async () => {
    const realtime = createMemoryRealtime<Topic, Event>();
    const onEvent = vi.fn();
    const states: string[] = [];
    realtime.subscribe(["staff"], onEvent, (state) => states.push(state));

    realtime.setState("disconnected");
    await realtime.publish("staff", staffChanged);
    realtime.setState("connected");

    expect(states).toEqual(["connected", "disconnected", "connected"]);
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("issues tokens that may only listen, to the granted topics", async () => {
    const token = await createMemoryRealtime<Topic, Event>().issue({
      clientId: "u1",
      topics: ["staff", "bar"],
    });
    expect(JSON.parse(token.capability)).toEqual({ staff: ["subscribe"], bar: ["subscribe"] });
  });
});

describe("listenOnlyCapability", () => {
  it("grants subscribe and nothing else, once per topic", () => {
    expect(listenOnlyCapability(["staff", "staff", "user:1"])).toEqual({
      staff: ["subscribe"],
      "user:1": ["subscribe"],
    });
  });
});

describe("reportingPublisher", () => {
  it("reports a failed send instead of throwing", async () => {
    const onError = vi.fn();
    const failing = { publish: () => Promise.reject(new Error("down")) };
    await reportingPublisher<Topic, Event>(failing, onError).publish("staff", staffChanged);
    expect(onError).toHaveBeenCalledWith(expect.any(Error), "staff", staffChanged);
  });
});

describe("Ably server", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("publishes the signal on the topic's channel, named by its type", async () => {
    const publish = vi.fn(async () => {});
    const client: AblyRestLike = {
      channels: { get: vi.fn(() => ({ publish })) },
      auth: { createTokenRequest: vi.fn() },
    };
    await createAblyServer<Topic, Event>({ apiKey: "", tokenTtlMs: 1, client }).publish(
      "staff",
      staffChanged,
    );
    expect(client.channels.get).toHaveBeenCalledWith("staff");
    expect(publish).toHaveBeenCalledWith("staff.changed", staffChanged);
  });

  it("signs a token request locally that may only subscribe to the granted topics", async () => {
    // Ably is never called in tests: signing a token request needs only the key.
    const offline = vi.fn(() => Promise.reject(new Error("no network in tests")));
    vi.stubGlobal("fetch", offline);
    const server = createAblyServer<Topic, Event>({
      apiKey: "testapp.testkey:not-a-real-secret",
      tokenTtlMs: 15 * 60_000,
    });

    const token = await server.issue({ clientId: "waiter-1", topics: ["bar"] });

    expect(offline).not.toHaveBeenCalled();
    expect(token).toMatchObject({ keyName: "testapp.testkey", clientId: "waiter-1", ttl: 900_000 });
    expect(JSON.parse(token.capability)).toEqual({ bar: ["subscribe"] });
    expect(JSON.stringify(token)).not.toContain("not-a-real-secret");
  });
});

describe("Ably subscriber", () => {
  function fakeClient() {
    const channelListeners = new Map<string, Set<(message: { data?: unknown }) => void>>();
    const stateListeners = new Set<(change: { current: string }) => void>();
    const client: AblyRealtimeLike = {
      channels: {
        get: (name) => ({
          subscribe: (listener) => {
            if (!channelListeners.has(name)) channelListeners.set(name, new Set());
            channelListeners.get(name)!.add(listener);
            return Promise.resolve();
          },
          unsubscribe: (listener) => channelListeners.get(name)?.delete(listener),
        }),
      },
      connection: {
        state: "connecting",
        on: (listener) => stateListeners.add(listener),
        off: (listener) => stateListeners.delete(listener),
      },
    };
    const deliver = (name: string, data: unknown) =>
      channelListeners.get(name)?.forEach((listener) => listener({ data }));
    const change = (current: string) => stateListeners.forEach((listener) => listener({ current }));
    return { client, deliver, change };
  }

  it("passes each channel's messages on with their topic, until unsubscribed", () => {
    const { client, deliver } = fakeClient();
    const onEvent = vi.fn();
    const unsubscribe = createAblySubscriber<Topic, Event>(client).subscribe(["staff"], onEvent);

    deliver("staff", staffChanged);
    unsubscribe();
    deliver("staff", staffChanged);

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith("staff", staffChanged);
  });

  it("reports Ably's connection states as connecting, connected or disconnected", () => {
    const { client, change } = fakeClient();
    const states: string[] = [];
    createAblySubscriber<Topic, Event>(client).subscribe(["staff"], vi.fn(), (state) =>
      states.push(state),
    );
    change("connected");
    change("suspended");
    expect(states).toEqual(["connecting", "connected", "disconnected"]);
    expect(["initialized", "closing", "closed", "failed"].map(connectionStateOf)).toEqual([
      "connecting",
      "disconnected",
      "disconnected",
      "disconnected",
    ]);
  });
});
