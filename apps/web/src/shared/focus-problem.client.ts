"use client";

import { useEffect, useRef } from "react";

/**
 * Moves the focus to the first field that is wrong, each time `problem` is a
 * new one: a long form's message may be out of sight of the button. Gives the
 * form's ref.
 */
export function useFocusProblem(problem: unknown) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!problem) return;
    const wrong = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    // A group of choices takes no focus itself.
    (wrong?.matches("fieldset") ? wrong.querySelector("input") : wrong)?.focus();
  }, [problem]);
  return form;
}
