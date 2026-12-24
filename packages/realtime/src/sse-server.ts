import { createHmac, timingSafeEqual } from "node:crypto";
import {
  listenOnlyCapability,
  type ListenGrant,
  type ListenToken,
  type RealtimeEvent,
  type RealtimePublisher,
  type TokenIssuer,
} from "./port";

/**
 * Carries signals between server processes: Redis pub/sub in production
 * (`redis-sse`), or one process's memory in tests. The app adapts its own
 * client, so this package does not depend on one.
 */
export interface SignalBus<Topic extends string, Event extends RealtimeEvent> {
  publish(topic: Topic, event: Event): Promise<void>;
  /** Starts listening on `topic`; the returned function stops it. */
  subscribe(
    topic: Topic,
    onEvent: (event: Event) => void,
  ): Promise<() => Promise<void> | void> | (() => Promise<void> | void);
}

export interface SseRealtimeOptions<Topic extends string, Event extends RealtimeEvent> {
  bus: SignalBus<Topic, Event>;
  /** Signs browser tokens. Server-only; at least 32 characters. */
  secret: string;
  /** How long a token, and so one stream, lasts. The browser connects again with a new one. */
  tokenTtlMs: number;
  /** How often a comment is sent on an idle stream, so proxies keep it open. */
  heartbeatMs?: number;
  now?: () => number;
}

/** What the SSE transport's token endpoint returns: a `ListenToken` the stream accepts. */
export interface SseListenToken extends ListenToken {
  transport: "sse";
  /** The signed token, sent back as the stream's `token` query parameter. */
  token: string;
  /** When it ends, in milliseconds since the epoch. */
  expires: number;
}

/** One signal on the stream: its topic and the event. */
export interface SseSignal<Topic extends string, Event extends RealtimeEvent> {
  topic: Topic;
  event: Event;
}

export interface SseRealtime<Topic extends string, Event extends RealtimeEvent>
  extends RealtimePublisher<Topic, Event>, TokenIssuer<Topic> {
  issue(grant: ListenGrant<Topic>): Promise<SseListenToken>;
  /**
   * The event stream for a token: every signal on its topics until the token
   * ends or `signal` aborts. A missing, forged or expired token gets 401 and
   * no stream.
   */
  stream(token: string | null, signal: AbortSignal): Promise<Response>;
  /** The grant a token carries, or `null` when it is not valid now. For tests. */
  verify(token: string): ListenGrant<Topic> | null;
}

interface TokenPayload {
  /** clientId */
  c: string;
  /** topics */
  t: string[];
  /** expires, ms since the epoch */
  e: number;
}

const encoder = new TextEncoder();

/**
 * Live updates over Server-Sent Events (ARCH-006 §3, `REALTIME_DRIVER=redis-sse`):
 * the server publishes on the bus, and each browser holds one stream that
 * relays the signals of the topics its token names. Tokens are signed here
 * (HMAC-SHA256) and carry their topics, so the stream needs no session
 * lookup; like Ably's, they are listen-only, since browsers never publish on
 * this transport at all.
 */
export function createSseRealtime<Topic extends string, Event extends RealtimeEvent>(
  options: SseRealtimeOptions<Topic, Event>,
): SseRealtime<Topic, Event> {
  if (options.secret.length < 32) throw new Error("The SSE token secret needs 32 characters");
  const now = options.now ?? Date.now;
  const heartbeatMs = options.heartbeatMs ?? 25_000;
  const sign = (body: string) =>
    createHmac("sha256", options.secret).update(`realtime:${body}`).digest("base64url");

  /** The token's payload when its signature holds and it has not ended, else `null`. */
  function check(token: string): TokenPayload | null {
    const [body, mac, extra] = token.split(".");
    if (!body || !mac || extra !== undefined) return null;
    const expected = Buffer.from(sign(body));
    const given = Buffer.from(mac);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    let payload: TokenPayload;
    try {
      payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as TokenPayload;
    } catch {
      return null;
    }
    if (typeof payload.e !== "number" || payload.e <= now()) return null;
    if (typeof payload.c !== "string" || !Array.isArray(payload.t)) return null;
    return payload;
  }

  function verify(token: string): ListenGrant<Topic> | null {
    const payload = check(token);
    return payload && { clientId: payload.c, topics: payload.t as Topic[] };
  }

  return {
    publish: (topic, event) => options.bus.publish(topic, event),

    async issue({ clientId, topics }) {
      const expires = now() + options.tokenTtlMs;
      const unique = [...new Set(topics)];
      const payload: TokenPayload = { c: clientId, t: unique, e: expires };
      const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
      return {
        transport: "sse",
        clientId,
        capability: JSON.stringify(listenOnlyCapability(unique)),
        token: `${body}.${sign(body)}`,
        expires,
      };
    },

    verify,

    async stream(token, signal) {
      const grant = token ? check(token) : null;
      if (!grant) {
        return Response.json(
          { error: { code: "unauthenticated", message: "Sign in again" } },
          { status: 401, headers: { "cache-control": "no-store" } },
        );
      }
      const topics = grant.t as Topic[];
      const stops: (() => Promise<void> | void)[] = [];
      const timers: ReturnType<typeof setTimeout>[] = [];
      let closed = false;

      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          const send = (text: string) => {
            if (!closed) controller.enqueue(encoder.encode(text));
          };
          const close = () => {
            if (closed) return;
            closed = true;
            for (const timer of timers) clearTimeout(timer);
            for (const stop of stops) void Promise.resolve(stop()).catch(() => {});
            try {
              controller.close();
            } catch {
              // Already closed by the reader going away.
            }
          };
          signal.addEventListener("abort", close, { once: true });

          for (const topic of topics) {
            stops.push(
              await options.bus.subscribe(topic, (event) => {
                const signalled: SseSignal<Topic, Event> = { topic, event };
                send(`data: ${JSON.stringify(signalled)}\n\n`);
              }),
            );
          }
          // `ready` once listening, so the browser shows "connected" only when
          // no signal can be missed any more.
          send("retry: 2000\nevent: ready\ndata: {}\n\n");
          const heartbeat = setInterval(() => send(": ping\n\n"), heartbeatMs);
          timers.push(heartbeat as unknown as ReturnType<typeof setTimeout>);
          // The stream ends with its token; the browser connects again with a new one,
          // whose topics follow the holder's role as it is then.
          timers.push(setTimeout(close, Math.max(0, grant.e - now())));
          if (signal.aborted) close();
        },
        cancel() {
          closed = true;
          for (const timer of timers) clearTimeout(timer);
          for (const stop of stops) void Promise.resolve(stop()).catch(() => {});
        },
      });

      return new Response(body, {
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          // `no-transform` keeps compression from buffering the stream.
          "cache-control": "no-cache, no-store, no-transform",
          connection: "keep-alive",
          "x-accel-buffering": "no",
        },
      });
    },
  };
}
