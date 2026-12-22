import type {
  ConnectionState,
  ListenGrant,
  ListenToken,
  RealtimeEvent,
  RealtimePublisher,
  RealtimeSubscriber,
  TokenIssuer,
} from "./port";
import { listenOnlyCapability } from "./port";

export interface PublishedSignal<Topic extends string, Event extends RealtimeEvent> {
  topic: Topic;
  event: Event;
}

/**
 * The in-process realtime for tests: publishing delivers to every current
 * subscriber of the topic before `publish` resolves, and every signal is kept
 * in `published`.
 */
export interface MemoryRealtime<Topic extends string, Event extends RealtimeEvent>
  extends RealtimePublisher<Topic, Event>, RealtimeSubscriber<Topic, Event>, TokenIssuer<Topic> {
  readonly published: PublishedSignal<Topic, Event>[];
  /** Tells every listener the connection changed, as a dropped network would. */
  setState(state: ConnectionState): void;
  /** Forgets every signal published so far. */
  clear(): void;
}

interface Listener<Topic extends string, Event extends RealtimeEvent> {
  topics: ReadonlySet<Topic>;
  onEvent: (topic: Topic, event: Event) => void;
  onState?: (state: ConnectionState) => void;
}

export function createMemoryRealtime<
  Topic extends string,
  Event extends RealtimeEvent,
>(): MemoryRealtime<Topic, Event> {
  const listeners = new Set<Listener<Topic, Event>>();
  let state: ConnectionState = "connected";
  const published: PublishedSignal<Topic, Event>[] = [];

  return {
    published,
    async publish(topic, event) {
      published.push({ topic, event });
      for (const listener of [...listeners]) {
        if (state === "connected" && listener.topics.has(topic)) listener.onEvent(topic, event);
      }
    },
    subscribe(topics, onEvent, onState) {
      const listener: Listener<Topic, Event> = { topics: new Set(topics), onEvent, onState };
      listeners.add(listener);
      onState?.(state);
      return () => {
        listeners.delete(listener);
      };
    },
    async issue({ clientId, topics }: ListenGrant<Topic>): Promise<ListenToken> {
      return { clientId, capability: JSON.stringify(listenOnlyCapability(topics)) };
    },
    setState(next) {
      state = next;
      for (const listener of [...listeners]) listener.onState?.(next);
    },
    clear() {
      published.length = 0;
    },
  };
}
