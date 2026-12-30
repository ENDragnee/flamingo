"use client";

import { useQueryClient } from "@tanstack/react-query";
import type { RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import type { ConnectionState, RealtimeSubscriber } from "@waldo/realtime";
import { createSseSubscriber } from "@waldo/realtime/sse-browser";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { applyLivePayload } from "./live-payloads";
import { refetchLive } from "./own-pace.client";

type Subscriber = RealtimeSubscriber<RealtimeTopic, RealtimeEvent>;

/** Where the browser asks for a listen-only token, and the SSE transport's stream (ARCH-004 §3). */
export const TOKEN_URL = "/api/realtime/token";
export const STREAM_URL = "/api/realtime/stream";

/** How long to wait before asking for the first token again after it failed. */
const FIRST_TOKEN_RETRY_MS = 3_000;
/** Signals that arrive together cause one refresh. */
const COALESCE_MS = 100;
/** How long later signals wait for a refresh under way; one that hangs is then started again. */
const REFRESH_LIMIT_MS = 2_000;

async function fetchToken(): Promise<Record<string, unknown>> {
  const response = await fetch(TOKEN_URL, { cache: "no-store", credentials: "same-origin" });
  if (!response.ok) throw new Error(`The realtime token was refused (${response.status})`);
  return (await response.json()) as Record<string, unknown>;
}

let shared: Promise<Subscriber> | null = null;

/**
 * The page's realtime subscriber, chosen by the server's transport: the
 * first token says `transport: "sse"` for Server-Sent Events (`redis-sse`,
 * and `memory` in tests), and anything else is an Ably token request. Ably's
 * client is loaded only when it is the transport.
 */
function liveSubscriber(): Promise<Subscriber> {
  shared ??= (async (): Promise<Subscriber> => {
    const first = await fetchToken();
    if (first["transport"] === "sse") {
      let pending: string | null = typeof first["token"] === "string" ? first["token"] : null;
      return createSseSubscriber<RealtimeTopic, RealtimeEvent>({
        // The first token is used once; every later connection asks for a new one.
        token: async () => {
          const ready = pending;
          pending = null;
          return ready ?? String((await fetchToken())["token"]);
        },
        streamUrl: STREAM_URL,
        network: window,
      });
    }
    const { createAblyClient, createAblySubscriber } = await import("@waldo/realtime/ably-browser");
    return createAblySubscriber<RealtimeTopic, RealtimeEvent>(createAblyClient(fetchToken));
  })().catch((error: unknown) => {
    shared = null;
    throw error;
  });
  return shared;
}

/**
 * Keeps the open screen current (DEC-0019): a signal on any of `topics`
 * redraws the server's part of the page (`router.refresh()`) and refetches
 * the client's queries, both through the normal permission-checked path. A
 * signal that carries the listener's own data (a notification on their
 * `user:{id}` topic) updates the query cache instead (`applyLivePayload`).
 * Refreshes run one at a time, and signals that arrive during one cause one more.
 * A query with a pace of its own (`useOwnPaceQuery`) is told, and reads in its time.
 * The queries are refetched once each time it is connected, the first time
 * included, since signals sent before that are gone; after a lost connection
 * the server's part is redrawn too. Returns the connection state, for the
 * offline notice.
 */
export function useLiveRefresh(topics: readonly RealtimeTopic[]): ConnectionState {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [state, setState] = useState<ConnectionState>("connecting");
  const key = [...topics].sort().join(" ");

  useEffect(() => {
    const wanted = key ? (key.split(" ") as RealtimeTopic[]) : [];
    let cancelled = false;
    let stop: (() => void) | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let coalesce: ReturnType<typeof setTimeout> | undefined;
    let lost = false;

    let refreshing = false;
    let again = false;

    // One at a time: a new refetch cancels the one under way, so signals that
    // keep coming would leave a slow connection with no answer at all. Those
    // that arrive meanwhile cause one more, as its answers may be older than they are.
    const refresh = async () => {
      if (refreshing) {
        again = true;
        return;
      }
      refreshing = true;
      const reads = refetchLive(queryClient);
      router.refresh();
      let limit: ReturnType<typeof setTimeout> | undefined;
      const tooLong = new Promise<void>((resolve) => {
        limit = setTimeout(resolve, REFRESH_LIMIT_MS);
      });
      await Promise.race([reads, tooLong]);
      clearTimeout(limit);
      refreshing = false;
      if (!again || cancelled) return;
      again = false;
      void refresh();
    };
    // Counted from the first signal, so signals that never pause can't put it off.
    const soon = () => {
      coalesce ??= setTimeout(() => {
        coalesce = undefined;
        void refresh();
      }, COALESCE_MS);
    };
    // A signal carrying the listener's own data updates the cache instead.
    const onSignal = (_topic: RealtimeTopic, event: RealtimeEvent) => {
      if (!applyLivePayload(queryClient, event)) soon();
    };
    const onState = (next: ConnectionState) => {
      if (cancelled) return;
      setState(next);
      if (next === "disconnected") lost = true;
      if (next !== "connected") return;
      // The lists were read before this page was listening. The server's part
      // of the page is left alone the first time: it was drawn a moment ago,
      // and drawing it again could get in the way of a tap.
      if (lost) void refresh();
      else void refetchLive(queryClient);
      lost = false;
    };

    const start = () => {
      liveSubscriber().then(
        (subscriber) => {
          if (!cancelled) stop = subscriber.subscribe(wanted, onSignal, onState);
        },
        () => {
          onState("disconnected");
          if (!cancelled) retry = setTimeout(start, FIRST_TOKEN_RETRY_MS);
        },
      );
    };
    // Back online before the first token arrived: try at once.
    const online = () => {
      if (stop || cancelled) return;
      clearTimeout(retry);
      start();
    };
    window.addEventListener("online", online);
    start();

    return () => {
      cancelled = true;
      clearTimeout(retry);
      clearTimeout(coalesce);
      window.removeEventListener("online", online);
      stop?.();
    };
  }, [key, queryClient, router]);

  return state;
}
