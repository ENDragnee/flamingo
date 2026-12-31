"use client";

import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { isUnanswered } from "./api-refusal";
import { useQueueAction } from "./queue-action.client";

/**
 * `useQueueAction` for a sheet: one request at a time, and nothing said once
 * the screen is left. With `keepsUnanswered` a request that got no answer is
 * still known then, for a form that lets only the very same one go again.
 */
export function useSheetAction<Action, Answer>(
  options: Parameters<typeof useQueueAction<Action, Answer>>[0],
  { keepsUnanswered = false }: { keepsUnanswered?: boolean } = {},
) {
  // Taps come faster than React draws the button as pending.
  const sending = useRef(false);
  const { act, clear, pending, refusal, error } = useQueueAction(options);
  const unanswered = error !== null && isUnanswered(error);

  // Next keeps this screen when it is left; what it said is old by then.
  const leave = useEffectEvent(() => {
    sending.current = false;
    if (!(keepsUnanswered && unanswered)) clear();
  });
  useLayoutEffect(() => () => leave(), []);

  const send = (action: Action) => {
    if (sending.current) return;
    sending.current = true;
    act(action, { onSettled: () => (sending.current = false) });
  };
  return {
    send,
    /** Forgets the last refusal. What is being sent goes on. */
    clear: () => {
      if (!sending.current) clear();
    },
    pending: pending !== null,
    refusal,
    /** The refusal as it came, for its `details`. */
    error,
    /** No answer came, so it may have gone through. */
    unanswered,
  };
}
