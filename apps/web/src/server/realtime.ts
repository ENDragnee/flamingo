import type { RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import {
  createMemoryRealtime,
  reportingPublisher,
  type EventCollector,
  type MemoryRealtime,
  type RealtimePublisher,
  type TokenIssuer,
} from "@waldo/realtime";
import { createAblyServer } from "@waldo/realtime/ably-server";
import { createSseRealtime, type SignalBus, type SseRealtime } from "@waldo/realtime/sse-server";
import { createRedis, type Redis, type Subscriber } from "@waldo/redis";
import { revalidateTag } from "next/cache";
import { after } from "next/server";
import { env } from "@/env";

type Publisher = RealtimePublisher<RealtimeTopic, RealtimeEvent>;
type Tokens = TokenIssuer<RealtimeTopic>;

/**
 * How long a browser's listen-only token lasts. Its topics follow the
 * holder's role when it is issued, so a role edit or deactivation stops new
 * signals within this time. Signals carry no data, so the gap shows nothing.
 */
const TOKEN_TTL_MS = 15 * 60_000;

type Bus = SignalBus<RealtimeTopic, RealtimeEvent>;

/**
 * Redis pub/sub as the SSE transport's bus: one `rt:{topic}` channel per
 * topic, and one subscriber connection for every open stream in this
 * process. Connected on first use, so a build opens nothing.
 */
function redisBus(url: string): Bus {
  let redis: Redis | undefined;
  let subscriber: Subscriber | undefined;
  const client = () =>
    (redis ??= createRedis({ url, keyPrefix: env.REDIS_KEY_PREFIX, environment: env.NODE_ENV }));
  const channel = (topic: RealtimeTopic) => client().keys.channel("rt", topic);
  return {
    publish: (topic, event) => client().publisher.publish(channel(topic), event),
    subscribe: (topic, onEvent) =>
      (subscriber ??= client().subscriber()).subscribe<RealtimeEvent>(channel(topic), onEvent),
  };
}

/** The memory realtime as the SSE transport's bus: one process, for tests and local work. */
function memoryBus(memory: MemoryRealtime<RealtimeTopic, RealtimeEvent>): Bus {
  return {
    publish: (topic, event) => memory.publish(topic, event),
    subscribe: (topic, onEvent) => memory.subscribe([topic], (_topic, event) => onEvent(event)),
  };
}

/** Browser tokens of the SSE transport are signed with a key derived from the auth secret. */
function sse(bus: Bus): SseRealtime<RealtimeTopic, RealtimeEvent> {
  return createSseRealtime({ bus, secret: env.BETTER_AUTH_SECRET, tokenTtlMs: TOKEN_TTL_MS });
}

function build(): {
  publisher: Publisher;
  tokens: Tokens;
  stream?: SseRealtime<RealtimeTopic, RealtimeEvent>["stream"];
  memory?: MemoryRealtime<RealtimeTopic, RealtimeEvent>;
} {
  switch (env.REALTIME_DRIVER) {
    case "ably": {
      // env-schema refuses `ably` without a key.
      const ably = createAblyServer<RealtimeTopic, RealtimeEvent>({
        apiKey: env.ABLY_API_KEY!,
        tokenTtlMs: TOKEN_TTL_MS,
      });
      return { publisher: ably, tokens: ably };
    }
    case "memory": {
      // One process: browsers listen over SSE, relayed from memory.
      const memory = createMemoryRealtime<RealtimeTopic, RealtimeEvent>();
      const relay = sse(memoryBus(memory));
      return { publisher: memory, tokens: relay, stream: relay.stream, memory };
    }
    case "redis-sse": {
      // env-schema refuses `redis-sse` without a URL.
      const relay = sse(redisBus(env.REDIS_URL!));
      return { publisher: relay, tokens: relay, stream: relay.stream };
    }
  }
}

const built = build();

/** Flamingo's realtime (ARCH-006 §3), chosen by `REALTIME_DRIVER`. */
export const realtime = {
  publisher: reportingPublisher(built.publisher, (error, topic, event) =>
    console.error(`realtime: ${event.type} on ${topic} was not sent`, error),
  ),
  tokens: built.tokens,
  /** The SSE stream (`GET /api/realtime/stream`) when the transport is SSE (`redis-sse`, `memory`). */
  stream: built.stream,
  /** The in-process realtime when `REALTIME_DRIVER=memory`, for tests to listen to. */
  memory: built.memory,
};

/**
 * The collector a use case is given. Each signal goes out with Next's
 * `after()`, once the response is sent (ARCH-004 §1): the use case adds it
 * after its transaction commits, and a lost one is covered by the screens'
 * refetch on reconnect.
 */
export function eventCollector(): EventCollector<RealtimeTopic, RealtimeEvent> {
  let menuChanged = false;
  return {
    add(topic, event) {
      if (event.type.startsWith("menu.") && !menuChanged) {
        menuChanged = true;
        invalidateMenuCache();
      }
      after(() => realtime.publisher.publish(topic, event));
    },
  };
}

/** The cache tag of the public menu, which epic 8 caches (EPIC-02/D5). */
export const MENU_CACHE_TAG = "menu";

/**
 * Marks the cached public menu stale after a menu write, once per request.
 * It runs here, in the app, because packages may not import Next
 * (EPIC-02/D5). With `max`, the next visitor is served the old page while
 * the new one is made.
 */
function invalidateMenuCache(): void {
  revalidateTag(MENU_CACHE_TAG, "max");
}
