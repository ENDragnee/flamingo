import type { Guard } from "../client/guard";
import { codecFor } from "../codec/codec";
import type { KeyBuilder } from "../keys/keys";
import type { Publisher } from "./types";

export interface PublisherDeps {
  guard: Guard;
  keys: KeyBuilder;
}

/** Publishes on the command connection — publishing is not subscribing. */
export function createPublisher(deps: PublisherDeps): Publisher {
  const { guard, keys } = deps;

  return {
    async publish(channel, message, codec) {
      const payload = codecFor(codec).encode(message);

      await guard.execute<number>({
        operation: "publish",
        namespace: keys.namespaceOf(channel),
        run: (client) => client.publish(channel, payload),
        // Swallowed by design: the contract is at-most-once, so a failed
        // publish is a message that did not arrive — the same outcome as a
        // subscriber that was not listening.
        fallback: () => 0,
      });
    },
  };
}
