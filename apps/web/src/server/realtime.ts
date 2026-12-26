import type { RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import {
  createMemoryRealtime,
  reportingPublisher,
  type EventCollector,
  type MemoryRealtime,
  type RealtimePublisher,
  type TokenIssuer,
} from "@waldo/realtime";
import { currentTx } from "@waldo/db";
import { createAblyServer } from "@waldo/realtime/ably-server";
import { createSseRealtime, type SignalBus, type SseRealtime } from "@waldo/realtime/sse-server";
import { revalidateTag } from "next/cache";
import { env } from "@/env";
import { createOutbox } from "./outbox";
import { redis } from "./redis";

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
 * Redis pub/sub as the SSE transport's bus, on the app's one client
 * (`redis()`): one `rt:{topic}` channel per topic, and one subscriber
 * connection for every open stream in this process. Connected on first use,
 * so a build opens nothing.
 */
function redisBus(): Bus {
  const channel = (topic: RealtimeTopic) => redis().keys.channel("rt", topic);
  return {
    publish: (topic, event) => redis().publisher.publish(channel(topic), event),
    subscribe: (topic, onEvent) =>
      redis().subscriber().subscribe<RealtimeEvent>(channel(topic), onEvent),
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
      // env-schema refuses `redis-sse` unless REDIS_ENABLED is true, with a URL.
      const relay = sse(redisBus());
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
 * The realtime outbox (`./outbox`): signals are saved with their write and
 * sent through the transport, which throws on a failed send so the message
 * stays unsent for the `outbox` job.
 */
export const outbox = createOutbox((topic, event) => built.publisher.publish(topic, event));

/**
 * The collector a use case is given. It adds each signal inside its write's
 * transaction, and the outbox sends it once that has committed, after the
 * response (ARCH-004 §1); the `outbox` job sends any that were lost.
 */
export function eventCollector(): EventCollector<RealtimeTopic, RealtimeEvent> {
  let menuChanged = false;
  const signals = outbox.collector();
  return {
    add(topic, event) {
      if (event.type.startsWith("menu.") && !menuChanged) {
        menuChanged = true;
        // Signals are added inside the write's transaction: mark the page
        // stale only once it has committed, or a page made in between would
        // keep the old menu.
        const scope = currentTx();
        if (scope) scope.afterCommit(invalidateMenuCache);
        else invalidateMenuCache();
      }
      signals.add(topic, event);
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
