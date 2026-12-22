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

function build(): {
  publisher: Publisher;
  tokens: Tokens;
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
      const memory = createMemoryRealtime<RealtimeTopic, RealtimeEvent>();
      return { publisher: memory, tokens: memory, memory };
    }
    case "redis-sse":
      throw new Error("REALTIME_DRIVER=redis-sse is not built yet; use ably (ARCH-006 §3)");
  }
}

const built = build();

/** Flamingo's realtime (ARCH-006 §3), chosen by `REALTIME_DRIVER`. */
export const realtime = {
  publisher: reportingPublisher(built.publisher, (error, topic, event) =>
    console.error(`realtime: ${event.type} on ${topic} was not sent`, error),
  ),
  tokens: built.tokens,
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
  return {
    add(topic, event) {
      after(() => realtime.publisher.publish(topic, event));
    },
  };
}
