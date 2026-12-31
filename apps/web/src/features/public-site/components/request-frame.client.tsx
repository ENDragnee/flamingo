"use client";

import { Button } from "@waldo/ui/components/button";
import { useSyncExternalStore, type ReactNode } from "react";
import { useFocusProblem } from "@/shared/focus-problem.client";
import { FormAlert, FormNote } from "@/shared/form-parts.client";
import type { useRequestForm } from "../hooks/use-request-form";
import { NOT_A_BOOKING, NOTHING_BOOKED_YET } from "../view-models/requests";
import { ButtonLink } from "./button-link.client";
import { RequestsClosed } from "./requests-closed";

const never = () => () => {};
/** False in the server's HTML, until React has taken the page over. */
const useReady = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );

interface RequestFrameProps {
  /** The form's name for a screen reader. */
  label: string;
  form: Pick<
    ReturnType<typeof useRequestForm<object>>,
    "step" | "message" | "problems" | "refused" | "send"
  >;
  phone: string | null;
  /** The fields. */
  children: ReactNode;
}

/** What both request forms have around their fields, and what takes their place (EPIC-08/D22). */
export function RequestFrame({ label, form, phone, children }: RequestFrameProps) {
  const { step, message, refused, send } = form;
  const ready = useReady();
  const element = useFocusProblem(refused);
  const sending = step === "sending";

  if (step === "closed") {
    return (
      <RequestsClosed phone={phone}>
        <FormNote>{message}</FormNote>
      </RequestsClosed>
    );
  }
  if (step === "received") {
    return (
      <div className="flex max-w-2xl flex-col items-start gap-4">
        <FormNote>{message}</FormNote>
        <p>{NOTHING_BOOKED_YET}</p>
        <ButtonLink href="/">Back to the site</ButtonLink>
      </div>
    );
  }
  return (
    <>
      <p className="max-w-[56ch] text-muted-foreground">{NOT_A_BOOKING}</p>
      <form
        ref={element}
        aria-label={label}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void send(String(new FormData(event.currentTarget).get("website") ?? ""));
        }}
        className="max-w-2xl rounded-lg border bg-card p-[clamp(16px,4vw,28px)]"
      >
        {/* Before that, typing would be lost, and sending would only reload the page. */}
        <fieldset disabled={!ready} className="flex min-w-0 flex-col gap-4">
          {children}
          <HiddenField />
          <div className="mt-2 flex flex-col gap-2.5">
            <FormAlert>{message}</FormAlert>
            <Button
              type="submit"
              size="lg"
              // Not `disabled`, which would drop the keyboard's focus.
              aria-disabled={sending}
              className="w-full sm:w-auto sm:min-w-56 sm:self-start"
            >
              {sending ? "Sending…" : "Send request"}
            </Button>
          </div>
        </fieldset>
      </form>
    </>
  );
}

/**
 * Only a bot fills it in, and its request is thrown away (EPIC-08/D5). So
 * nothing else may: it is off the screen, out of the keyboard's and a screen
 * reader's way, and password managers are told to leave it alone too.
 */
const HiddenField = () => (
  <div aria-hidden="true" className="absolute -left-[9999px]">
    <label>
      Website
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        data-1p-ignore=""
        data-bwignore=""
        data-lpignore="true"
        data-form-type="other"
      />
    </label>
  </div>
);
