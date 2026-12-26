/**
 * The realtime port (DEC-0019, ARCH-006 §3). The server publishes a small
 * signal on a topic after a write; screens listening on that topic refetch
 * through the normal, permission-checked path. Signals never carry data.
 *
 * Topic names and event shapes are the app's: they are type parameters here.
 */

/** A "something changed" signal: what kind of record, and which one. */
export interface RealtimeEvent {
  type: string;
  id: string;
}

/** The server side: sends one signal. Only the server ever publishes. */
export interface RealtimePublisher<Topic extends string, Event extends RealtimeEvent> {
  publish(topic: Topic, event: Event): Promise<void>;
}

/** How a listener's connection stands; `disconnected` shows the offline notice. */
export type ConnectionState = "connecting" | "connected" | "disconnected";

/** The browser side: listens to topics until the returned function is called. */
export interface RealtimeSubscriber<Topic extends string, Event extends RealtimeEvent> {
  subscribe(
    topics: readonly Topic[],
    onEvent: (topic: Topic, event: Event) => void,
    onState?: (state: ConnectionState) => void,
  ): () => void;
}

/**
 * What a use case is given: it adds a signal for a write, and the app
 * decides how and when to send it (Flamingo: saved with the write, sent
 * once it commits).
 */
export interface EventCollector<Topic extends string, Event extends RealtimeEvent> {
  add(topic: Topic, event: Event): void;
}

/** Who a browser token is for and which topics it may listen to. */
export interface ListenGrant<Topic extends string> {
  clientId: string;
  topics: readonly Topic[];
}

/**
 * What the token endpoint returns to a browser. `capability` is the JSON the
 * transport enforces: every topic maps to `["subscribe"]` and nothing else.
 */
export interface ListenToken {
  clientId: string;
  capability: string;
  [field: string]: unknown;
}

/** Issues listen-only tokens. */
export interface TokenIssuer<Topic extends string> {
  issue(grant: ListenGrant<Topic>): Promise<ListenToken>;
}

/** The only operation a browser token holds. */
export const LISTEN_ONLY = ["subscribe"] as const;

/** The capability for a listen-only token: each topic, subscribe only. */
export function listenOnlyCapability(topics: readonly string[]): Record<string, string[]> {
  return Object.fromEntries([...new Set(topics)].map((topic) => [topic, [...LISTEN_ONLY]]));
}

/**
 * Wraps a publisher so a failed send is reported and never thrown: the write
 * it signals has already committed, and screens catch up on reconnect and on
 * their safety refetch.
 */
export function reportingPublisher<Topic extends string, Event extends RealtimeEvent>(
  publisher: RealtimePublisher<Topic, Event>,
  onError: (error: unknown, topic: Topic, event: Event) => void,
): RealtimePublisher<Topic, Event> {
  return {
    async publish(topic, event) {
      try {
        await publisher.publish(topic, event);
      } catch (error) {
        onError(error, topic, event);
      }
    },
  };
}
