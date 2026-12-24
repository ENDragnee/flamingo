import { Realtime, type TokenRequest } from "ably";
import type { ConnectionState, RealtimeEvent, RealtimeSubscriber } from "./port";

type AblyMessageListener = (message: { data?: unknown }) => void;
type AblyStateListener = (change: { current: string }) => void;

/**
 * The part of Ably's realtime client the subscriber uses. The app makes the
 * client (`new Realtime({ authUrl })`), so it chooses where tokens come from.
 */
export interface AblyRealtimeLike {
  channels: {
    get(name: string): {
      subscribe(listener: AblyMessageListener): unknown;
      unsubscribe(listener: AblyMessageListener): void;
    };
  };
  connection: {
    state: string;
    on(listener: AblyStateListener): void;
    off(listener: AblyStateListener): void;
  };
}

/** Ably's connection states, as the three the screens show. */
export function connectionStateOf(ablyState: string): ConnectionState {
  if (ablyState === "connected") return "connected";
  if (ablyState === "initialized" || ablyState === "connecting") return "connecting";
  return "disconnected";
}

/**
 * Ably for the browser: listens on each topic's channel and reports the
 * connection state. It never publishes; its token could not anyway.
 */
export function createAblySubscriber<Topic extends string, Event extends RealtimeEvent>(
  client: AblyRealtimeLike,
): RealtimeSubscriber<Topic, Event> {
  return {
    subscribe(topics, onEvent, onState) {
      const subscriptions = [...new Set(topics)].map((topic) => {
        const channel = client.channels.get(topic);
        const listener: AblyMessageListener = (message) => onEvent(topic, message.data as Event);
        void Promise.resolve(channel.subscribe(listener)).catch(() => {});
        return () => channel.unsubscribe(listener);
      });
      const stateListener: AblyStateListener = (change) =>
        onState?.(connectionStateOf(change.current));
      client.connection.on(stateListener);
      onState?.(connectionStateOf(client.connection.state));

      return () => {
        for (const unsubscribe of subscriptions) unsubscribe();
        client.connection.off(stateListener);
      };
    },
  };
}

/**
 * The app's Ably client, authenticated by `tokenRequest`: the app's token
 * endpoint, asked again before each token ends. The API key stays on the server.
 */
export function createAblyClient(tokenRequest: () => Promise<unknown>): AblyRealtimeLike {
  const client = new Realtime({
    authCallback: (_params, callback) => {
      tokenRequest().then(
        (request) => callback(null, request as TokenRequest),
        (error: unknown) => callback(String(error), null),
      );
    },
  });
  return client as unknown as AblyRealtimeLike;
}
