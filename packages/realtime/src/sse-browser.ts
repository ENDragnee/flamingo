import type { ConnectionState, RealtimeEvent, RealtimeSubscriber } from "./port";

/** The part of the browser's `EventSource` the subscriber uses; tests pass a fake. */
export interface EventSourceLike {
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void;
  close(): void;
}

/** The part of `window` the subscriber watches: going offline and back online. */
export interface NetworkEvents {
  addEventListener(type: "online" | "offline", listener: () => void): void;
  removeEventListener(type: "online" | "offline", listener: () => void): void;
}

export interface SseSubscriberOptions {
  /** A fresh signed token (from the app's token endpoint), asked for on every connection. */
  token: () => Promise<string>;
  /** The stream URL; the token is added as its `token` query parameter. */
  streamUrl: string;
  /** Makes the event source; the browser's `EventSource` by default. */
  connect?: (url: string) => EventSourceLike;
  /** The window, to hear `offline` and `online` at once; leave out where there is none. */
  network?: NetworkEvents;
  /** Waits before each reconnection attempt in turn; the last repeats. */
  retryDelaysMs?: readonly number[];
}

const DEFAULT_RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000];

/**
 * Server-Sent Events for the browser (the `redis-sse` transport, ARCH-006 §3):
 * one stream per subscription, reconnected with a new token whenever it ends,
 * whether the token ran out, the server restarted or the network dropped.
 * `onState` reports `connected` only once the server says it is listening.
 */
export function createSseSubscriber<Topic extends string, Event extends RealtimeEvent>(
  options: SseSubscriberOptions,
): RealtimeSubscriber<Topic, Event> {
  const delays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const connect =
    options.connect ??
    ((url: string) => {
      const { EventSource } = globalThis as unknown as {
        EventSource: new (url: string) => EventSourceLike;
      };
      return new EventSource(url);
    });

  return {
    subscribe(topics, onEvent, onState) {
      const wanted = new Set<string>(topics);
      let source: EventSourceLike | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let attempt = 0;
      let stopped = false;
      let state: ConnectionState | null = null;

      const report = (next: ConnectionState) => {
        if (next === state) return;
        state = next;
        onState?.(next);
      };

      const drop = () => {
        source?.close();
        source = null;
        if (timer) clearTimeout(timer);
        timer = null;
      };

      const retryLater = () => {
        drop();
        if (stopped) return;
        report("disconnected");
        const delay = delays[Math.min(attempt, delays.length - 1)] ?? 1_000;
        attempt += 1;
        timer = setTimeout(open, delay);
      };

      async function open() {
        drop();
        if (stopped) return;
        if (state !== "disconnected") report("connecting");
        let token: string;
        try {
          token = await options.token();
        } catch {
          retryLater();
          return;
        }
        if (stopped) return;
        const separator = options.streamUrl.includes("?") ? "&" : "?";
        const current = connect(
          `${options.streamUrl}${separator}token=${encodeURIComponent(token)}`,
        );
        source = current;
        current.addEventListener("ready", () => {
          if (source !== current) return;
          attempt = 0;
          report("connected");
        });
        current.addEventListener("message", ({ data }) => {
          if (source !== current || typeof data !== "string") return;
          let signal: { topic?: unknown; event?: unknown };
          try {
            signal = JSON.parse(data) as typeof signal;
          } catch {
            return;
          }
          if (typeof signal.topic === "string" && wanted.has(signal.topic)) {
            onEvent(signal.topic as Topic, signal.event as Event);
          }
        });
        // The browser would reconnect by itself, but with the old token; this
        // asks for a new one instead.
        current.addEventListener("error", () => {
          if (source === current) retryLater();
        });
      }

      const offline = () => {
        drop();
        report("disconnected");
      };
      const online = () => {
        attempt = 0;
        void open();
      };
      options.network?.addEventListener("offline", offline);
      options.network?.addEventListener("online", online);

      void open();

      return () => {
        stopped = true;
        drop();
        options.network?.removeEventListener("offline", offline);
        options.network?.removeEventListener("online", online);
      };
    },
  };
}
