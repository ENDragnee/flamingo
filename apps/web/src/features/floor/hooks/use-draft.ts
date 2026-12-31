"use client";

import {
  addDraftItem,
  removeDraftItem,
  updateDraftItem,
  type Bill,
  type RoundItem,
} from "@waldo/api-client";
import { useLayoutEffect, useRef, useState } from "react";
import { isUnanswered, SERVER_UNREACHABLE } from "@/shared/api-refusal";
import { draftOf, roundRefusalOf } from "../view-models/bills";
import {
  afterStep,
  MOST_PER_LINE,
  nextStep,
  wantedLines,
  withEdits,
  type DraftLine,
  type DraftStep,
} from "../view-models/draft";
import { useBillCache, useLatestBill } from "./use-bill";

/** Why a change to one serve was undone; said until that serve is changed again. */
export interface ServeRefusal {
  serveId: string;
  message: string;
}

/** Makes one step on the bill's draft, and gives the bill it answers with. */
async function make(billId: string, step: DraftStep): Promise<Bill> {
  if (step.kind === "add") {
    return (await addDraftItem({ path: { id: billId }, body: step.body })).data.data;
  }
  const path = { id: billId, itemId: step.lineId };
  return step.kind === "change"
    ? (await updateDraftItem({ path, body: step.body })).data.data
    : (await removeDraftItem({ path })).data.data;
}

/**
 * The bill's draft, changed at once and saved behind (EPIC-03/D4). One request
 * runs at a time and each says how a line should be, so quick taps join into
 * the next one. These routes take no `Idempotency-Key`: after a request that
 * got no answer nothing more is sent until the bill was read again, and the
 * change waits as `unsaved`. A change the API refuses is undone and said.
 */
export function useDraft(bill: Bill) {
  const { current, save, read, refresh, refreshMenu } = useBillCache(bill.id);
  // Drawn together with `edits`: a count that fell back for a frame would lose a tap.
  const drawn = useLatestBill(bill);
  const [edits, setEdits] = useState<readonly DraftLine[]>([]);
  // What the taps before this one changed, which React may not have drawn yet.
  const latest = useRef<readonly DraftLine[]>([]);
  const running = useRef<Promise<boolean> | null>(null);
  const unanswered = useRef<{ key: string; step: DraftStep } | null>(null);
  const [refusals, setRefusals] = useState<readonly ServeRefusal[]>([]);
  const [unsaved, setUnsaved] = useState<string | null>(null);

  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(() => () => setRefusals([]), []);

  const hold = (next: readonly DraftLine[]) => {
    latest.current = next;
    setEdits(next);
  };
  const refuse = (serveId: string, message: string) =>
    setRefusals((said) => [
      ...said.filter((one) => one.serveId !== serveId && one.message !== message),
      { serveId, message },
    ]);
  const drop = (key: string) => hold(latest.current.filter((edit) => edit.key !== key));
  const saved = (): readonly RoundItem[] => draftOf(current() ?? bill)?.items ?? [];
  const stepped = (key: string, step: DraftStep) =>
    hold(latest.current.map((edit) => (edit.key === key ? afterStep(edit, step, saved()) : edit)));

  /** Saves every change, oldest first. False when one was refused or got no answer. */
  const saveAll = async (): Promise<boolean> => {
    let clean = true;
    let wrote = false;
    setUnsaved(null);
    const missed = unanswered.current;
    if (missed) {
      try {
        await read(() => stepped(missed.key, missed.step));
      } catch (error) {
        setUnsaved(isUnanswered(error) ? SERVER_UNREACHABLE : roundRefusalOf(error).message);
        return false;
      }
      unanswered.current = null;
    }
    for (let edit = latest.current[0]; edit; edit = latest.current[0]) {
      const { key } = edit;
      const step = nextStep(edit, saved());
      if (!step) {
        drop(key);
        continue;
      }
      wrote = true;
      try {
        // One at a time: each step depends on what the one before it left.
        // oxlint-disable-next-line no-await-in-loop
        await save(await make(bill.id, step), () => stepped(key, step));
        const after = latest.current.find((other) => other.key === key);
        // Nothing more was asked of it, so an answer that differs is how it is now.
        if (after === edit && nextStep(edit, saved())) drop(key);
      } catch (error) {
        if (isUnanswered(error)) {
          unanswered.current = { key, step };
          setUnsaved(SERVER_UNREACHABLE);
          return false;
        }
        clean = false;
        refuse(edit.serveId, roundRefusalOf(error).message);
        if (step.kind === "add") refreshMenu();
        // The bill may have changed elsewhere: closed, or its round sent.
        // oxlint-disable-next-line no-await-in-loop
        const now = await read().catch(() => null);
        if (now === null || now.status === "open") drop(key);
        else hold([]);
      }
    }
    if (wrote) refresh();
    return clean;
  };

  const flush = (): Promise<boolean> =>
    (running.current ??= saveAll().finally(() => {
      running.current = null;
    }));

  /** Changes lines of the draft as it is now, taps not drawn yet included. */
  const change = (edit: (lines: readonly DraftLine[]) => readonly DraftLine[]) => {
    const changed = edit(wantedLines(saved(), latest.current));
    if (changed.length === 0) return;
    const tooMany = changed.find(({ quantity }) => quantity > MOST_PER_LINE);
    if (tooMany) {
      refuse(tooMany.serveId, `One line holds at most ${MOST_PER_LINE}.`);
      return;
    }
    // Another serve's stays: with quick taps it may not have been read yet.
    setRefusals((said) =>
      said.filter((one) => !changed.some(({ serveId }) => serveId === one.serveId)),
    );
    hold(withEdits(latest.current, changed));
    void flush();
  };

  return {
    lines: wantedLines(draftOf(drawn)?.items ?? [], edits).filter(({ quantity }) => quantity > 0),
    change,
    /** Tries again to save what got no answer, or waits for what is being saved. */
    flush,
    refusals,
    /** Before a send: forgets what was said, and saves what is left. */
    settle: () => {
      setRefusals([]);
      return flush();
    },
    /** Why the last changes are not on the bill yet; they are kept. */
    unsaved,
  };
}
