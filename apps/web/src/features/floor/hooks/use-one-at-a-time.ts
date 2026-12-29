"use client";

import { useRef, useTransition, type TransitionStartFunction } from "react";

/**
 * Runs one action at a time: a call while one runs does nothing. For writes
 * that take no `Idempotency-Key`, so a quick double tap sends one request.
 */
export function useOneAtATime() {
  const [pending, startTransition] = useTransition();
  // `pending` is only true once React has drawn it; two taps can come before.
  const running = useRef(false);

  const run = (action: (startTransition: TransitionStartFunction) => Promise<void>) => {
    if (running.current || pending) return;
    running.current = true;
    startTransition(() =>
      action(startTransition).finally(() => {
        running.current = false;
      }),
    );
  };
  return { run, pending };
}
