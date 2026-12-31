"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { listTableQrCodes, listTablesQueryKey, replaceTableQrCode } from "@waldo/api-client";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import { isGone, isUnanswered } from "@/shared/api-refusal";
import {
  cannotTell,
  codeRefusalOf,
  codeState,
  replaced,
  whatHappened,
  type CodeState,
  type Doubt,
  type Outcome,
} from "../view-models/table-codes";

/** Reads the codes again to find out what became of a replacement, rather than guess. */
async function lookUp(since: CodeState, doubt: Doubt): Promise<Outcome> {
  try {
    const codes = (await listTableQrCodes()).data.data;
    const now = codes.find(({ id }) => id === since.id);
    return whatHappened(since, now && codeState(now), doubt);
  } catch {
    return cannotTell(since, doubt);
  }
}

/**
 * The route takes no `Idempotency-Key`: the version guards a request that
 * arrives twice (DEC-0020), and `lookUp` tells what a lost answer said.
 */
async function replace(since: CodeState): Promise<Outcome> {
  try {
    const answer = await replaceTableQrCode({
      path: { id: since.id },
      body: { version: since.version },
    });
    return replaced(codeState(answer.data.data));
  } catch (error) {
    if (isUnanswered(error)) return lookUp(since, "unanswered");
    if (isGone(error)) return lookUp(since, "changed");
    throw error;
  }
}

/**
 * Replacing one table's code. `table` is what the server drew last; the new
 * code is drawn there too, so after each outcome the page is drawn again and
 * the old code is held back (`showsCode`) until that has arrived.
 */
export function useReplaceCode(table: CodeState) {
  const router = useRouter();
  const queryClient = useQueryClient();
  /** The table as it was when admin was asked: that is the code they agree to replace. */
  const [asking, setAsking] = useState<CodeState | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // Taps come faster than React draws the button as pending, and a second
  // request would be refused as someone else's change.
  const sending = useRef(false);

  const { mutate, reset, isPending, error } = useMutation({
    // With no connection it fails at once, not held back unsaid.
    networkMode: "always",
    mutationFn: (run: () => Promise<Outcome>) => run(),
    onSuccess: (found) => {
      setAsking(null);
      setOutcome(found);
      if (found.kind === "unknown") return;
      // The table has a new version: forget the old one, so that the tables
      // screen cannot edit from it (EPIC-08/D19).
      void queryClient.resetQueries({ queryKey: listTablesQueryKey() });
      router.refresh();
    },
    onSettled: () => {
      sending.current = false;
    },
  });
  const run = (action: () => Promise<Outcome>) => {
    if (sending.current) return;
    sending.current = true;
    mutate(action);
  };

  // Next keeps this page when it is left; coming back draws the code again.
  useLayoutEffect(
    () => () => {
      setAsking(null);
      setOutcome(null);
      if (!sending.current) reset();
    },
    [reset],
  );

  // The page may learn of a new code by itself, from a live signal.
  const said =
    outcome?.kind === "unknown" && outcome.since.issuedAt !== table.issuedAt
      ? whatHappened(outcome.since, table, outcome.doubt)
      : outcome;
  const waiting = said?.kind === "known" && table.version < said.now.version;
  // What was said is about one code; a later one has nothing to do with it.
  const current =
    said?.kind === "known" && !waiting && said.now.issuedAt !== table.issuedAt ? null : said;

  return {
    asking,
    ask: () => {
      reset();
      setOutcome(null);
      setAsking(table);
    },
    cancel: () => {
      if (!sending.current) setAsking(null);
    },
    confirm: () => {
      if (asking) run(() => replace(asking));
    },
    /** Reads the codes again after they could not be read. */
    checkAgain: () => {
      if (current?.kind === "unknown") run(() => lookUp(current.since, current.doubt));
    },
    pending: isPending,
    refusal: error ? codeRefusalOf(error) : null,
    outcome: current,
    /** The new code is on its way from the server. */
    waiting,
    showsCode: !waiting && current?.kind !== "unknown" && current?.kind !== "removed",
  };
}
