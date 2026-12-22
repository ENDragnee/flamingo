import { Rest } from "ably";
import {
  listenOnlyCapability,
  type ListenToken,
  type RealtimeEvent,
  type RealtimePublisher,
  type TokenIssuer,
} from "./port";

/** The part of Ably's REST client these adapters use; tests pass a fake. */
export interface AblyRestLike {
  channels: { get(name: string): { publish(name: string, data: unknown): Promise<void> } };
  auth: {
    createTokenRequest(params: {
      clientId: string;
      capability: Record<string, string[]>;
      ttl: number;
    }): Promise<{ capability: string; clientId?: string }>;
  };
}

export interface AblyServerOptions {
  /** The server-only API key. It never reaches a browser. */
  apiKey: string;
  /** How long a browser token lasts; the browser asks for a new one before then. */
  tokenTtlMs: number;
  /** Replaces Ably's REST client, for tests. */
  client?: AblyRestLike;
}

/**
 * Ably for the server: publishes with the API key over REST (no open
 * connection, so it runs on any host) and signs listen-only token requests
 * for browsers. Signing is local; Ably checks the request when the browser
 * presents it.
 */
export function createAblyServer<Topic extends string, Event extends RealtimeEvent>(
  options: AblyServerOptions,
): RealtimePublisher<Topic, Event> & TokenIssuer<Topic> {
  const client: AblyRestLike =
    options.client ?? (new Rest({ key: options.apiKey }) as unknown as AblyRestLike);

  return {
    async publish(topic, event) {
      await client.channels.get(topic).publish(event.type, event);
    },
    async issue({ clientId, topics }): Promise<ListenToken> {
      const request = await client.auth.createTokenRequest({
        clientId,
        capability: listenOnlyCapability(topics),
        ttl: options.tokenTtlMs,
      });
      return { ...request, clientId, capability: request.capability };
    },
  };
}
