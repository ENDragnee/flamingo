import type { Codec } from "../codec/codec";
import type { Channel } from "../keys/keys";

export type Unsubscribe = () => Promise<void>;

export interface Publisher {
  /**
   * Fire and forget, at most once. A subscriber that is disconnected when this
   * runs never sees the message and nothing anywhere records that it didn't —
   * that is Redis pub/sub, not a limitation of this wrapper. Anything that
   * must not be lost is written to Postgres first.
   */
  publish<T>(channel: Channel, message: T, codec?: Codec<T>): Promise<void>;
}

export interface Subscriber {
  subscribe<T>(
    channel: Channel,
    handler: (message: T) => void,
    codec?: Codec<T>,
  ): Promise<Unsubscribe>;
  /**
   * Called after the connection came back, before any further messages.
   *
   * Subscribers have a gap after a reconnect. A local cache layer's correct
   * response is to drop itself; pretending continuity is how stale data
   * outlives an invalidation.
   */
  onReconnect(listener: () => void): void;
  close(): Promise<void>;
}
