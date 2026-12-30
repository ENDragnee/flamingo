"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/** For what takes the place of a control: it gets the focus when that control had it. */
export function useFocusWhenLost<Element extends HTMLElement>() {
  const ref = useRef<Element>(null);
  useLayoutEffect(() => {
    if (document.activeElement === document.body) ref.current?.focus();
  }, []);
  return ref;
}

/** What a form says under its button; it takes no room with nothing to say. */
export const FormAlert = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
    {children}
  </p>
);

/** What takes a form's place while it can't be used, for a screen reader too. */
export function FormNote({ children }: { children: ReactNode }) {
  const note = useFocusWhenLost<HTMLParagraphElement>();
  return (
    <p
      ref={note}
      role="alert"
      tabIndex={-1}
      className="rounded-md bg-muted px-3.5 py-3 font-semibold outline-none"
    >
      {children}
    </p>
  );
}

interface ChoiceProps<Value extends string> {
  legend: string;
  name: string;
  options: readonly { value: Value; label: string }[];
  chosen: Value;
  onChoose: (value: Value) => void;
}

/** One of a few, each a button's size. */
export function Choice<Value extends string>({
  legend,
  name,
  options,
  chosen,
  onChoose,
}: ChoiceProps<Value>) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(({ value, label }) => (
          <label
            key={value}
            className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md border bg-card px-3 font-semibold whitespace-nowrap text-muted-foreground hover:text-foreground has-checked:border-primary has-checked:bg-accent has-checked:text-accent-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={chosen === value}
              onChange={() => onChoose(value)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
