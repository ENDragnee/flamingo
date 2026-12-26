import { signalFor, type RealtimeEvent, type RealtimeTopic } from "@waldo/contracts";
import { createOutboxStore, currentTx, type OutboxEntry, type TxScope } from "@waldo/db";
import type { EventCollector } from "@waldo/realtime";
import { newId } from "@waldo/shared";
import { after } from "next/server";
import { env } from "@/env";
import { clock } from "./clock";
import { db } from "./db";

/** One signal as the outbox keeps it. */
export interface OutboxSignal {
  topic: RealtimeTopic;
  event: RealtimeEvent;
}

/** Sends one signal; rejects when it was not sent. */
export type SendSignal = (topic: RealtimeTopic, event: RealtimeEvent) => Promise<void>;

/** A message still unsent this long after its write is the `outbox` job's to send. */
export const OUTBOX_GRACE_MS = 30_000;
/** A message still unsent after this long is given up: screens have refetched since. */
export const OUTBOX_GIVE_UP_MS = 60 * 60_000;
/** Sent messages are kept this long, then deleted. */
export const OUTBOX_KEEP_SENT_MS = 24 * 60 * 60_000;
/** The most messages one run of the `outbox` job sends. */
const OUTBOX_BATCH = 200;

const store = createOutboxStore<OutboxSignal>(db);

/** The message each transaction's signals go into, one per transaction. */
const staged = new WeakMap<TxScope, OutboxSignal[]>();

/**
 * The realtime outbox: each write's signals are saved in its own
 * transaction (`OutboxMessage`), published once it commits, and marked
 * sent. The `outbox` job sends what a dead process or a failed publish left
 * behind, so delivery is at least once: a screen may hear a signal twice,
 * which costs it one more refetch.
 */
export function createOutbox(send: SendSignal) {
  /** Sends every signal of a message; true when all of them went. */
  async function sendAll(entry: OutboxEntry<OutboxSignal>): Promise<boolean> {
    // All at once, so the memory transport delivers them before the response.
    const results = await Promise.allSettled(entry.signals.map((s) => send(s.topic, s.event)));
    results.forEach((result, index) => {
      if (result.status === "rejected") {
        const { topic, event } = entry.signals[index]!;
        console.error(`realtime: ${event.type} on ${topic} was not sent`, result.reason);
      }
    });
    return results.every((result) => result.status === "fulfilled");
  }

  /** Sends messages and marks the ones fully sent; returns how many were. */
  async function deliver(entries: readonly OutboxEntry<OutboxSignal>[]): Promise<number> {
    const sent: string[] = [];
    for (const entry of entries) if (await sendAll(entry)) sent.push(entry.id);
    try {
      await store.markSent(sent, clock.now());
    } catch (error) {
      // Left unsent, the job sends them again: once more is harmless.
      console.error("realtime: the outbox could not mark messages sent", error);
    }
    return sent.length;
  }

  /** Sends a committed message after the response, as the signals went before (ARCH-004 §1). */
  function deliverAfterResponse(entry: OutboxEntry<OutboxSignal>): void {
    after(() => deliver([entry]));
  }

  return {
    /**
     * The collector a use case is given. Called inside `withTx`, a signal
     * joins that transaction's message, which is written as its last step
     * and sent once it commits; a rollback or a refusal (`err`) sends
     * nothing. Called outside one, the signal gets a message of its own.
     * A signal on a shared topic keeps only `{ type, id }` (`signalFor`).
     */
    collector(): EventCollector<RealtimeTopic, RealtimeEvent> {
      let loose: OutboxSignal[] | null = null;
      return {
        add(topic, event) {
          const scope = currentTx();
          if (scope) {
            let signals = staged.get(scope);
            if (!signals) {
              signals = [];
              staged.set(scope, signals);
              const entry = { id: newId(), signals };
              scope.beforeCommit((tx) => store.write(tx, { ...entry, createdAt: clock.now() }));
              scope.afterCommit(() => deliverAfterResponse(entry));
            }
            signals.push({ topic, event: signalFor(topic, event) });
            return;
          }
          if (env.NODE_ENV !== "production") {
            console.warn(`realtime: ${event.type} was added outside a transaction`);
          }
          if (!loose) {
            const signals: OutboxSignal[] = (loose = []);
            const entry = { id: newId(), signals };
            // The signals added in the same turn share the message.
            const written = Promise.resolve().then(async () => {
              loose = null;
              await store.write(db, { ...entry, createdAt: clock.now() });
            });
            after(() => written.then(() => deliver([entry])));
          }
          loose.push({ topic, event: signalFor(topic, event) });
        },
      };
    },

    /**
     * The `outbox` job (ARCH-006 §6, every minute): sends again each message
     * left unsent past the grace period, oldest first, gives up on those
     * past an hour, and deletes those sent over a day ago. Two runs at once
     * take different messages.
     */
    async job(): Promise<Record<string, unknown>> {
      const now = clock.now();
      const ago = (ms: number) => new Date(now.getTime() - ms);
      const abandoned = await store.deleteUnsent(ago(OUTBOX_GIVE_UP_MS));
      if (abandoned > 0) console.error(`realtime: the outbox gave up on ${abandoned} message(s)`);
      const due = await store.claimUnsent({
        before: ago(OUTBOX_GRACE_MS),
        now,
        limit: OUTBOX_BATCH,
      });
      const sent = due.length > 0 ? await deliver(due) : 0;
      const deleted = await store.deleteSent(ago(OUTBOX_KEEP_SENT_MS));
      return { sent, failed: due.length - sent, abandoned, deleted };
    },
  };
}
