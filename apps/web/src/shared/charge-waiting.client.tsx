"use client";

import { santim } from "@waldo/shared";
import { Button, buttonVariants } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import { useId, useState, type FormEvent } from "react";
import type { Refusal } from "./api-refusal";
import { Field, invalid } from "./panel-form.client";
import { cardForm, clockText, guestTask, secondsLeft, type ShownCharge } from "./charges";
import { FormAlert, useFocusWhenLost } from "./form-parts.client";
import { METHOD_LABEL } from "./payment-methods";
import { useSeconds, type Charging } from "./use-charges.client";

interface ChargeWaitingProps {
  shown: Extract<ShownCharge, { state: "waiting" }>;
  /** Why it can't be read now. */
  unread: string | null;
  /** Why something else was not done: this charge was already waiting. */
  refusal: Refusal | null;
  charging: Pick<Charging<unknown>, "enterCode" | "cancel" | "codeRefusal" | "cancelRefusal">;
  /** Something of the sheet is being sent. */
  pending: boolean;
  onEdit: () => void;
}

/**
 * A charge that waits for the guest (FEATURE-0410, task 10.9): what they must
 * do, how long they have, and "Cancel the charge". A card has the link to the
 * provider's form (FEATURE-0411), which can be opened as often as needed. It
 * takes the payment form's place, so nothing else is paid on the same part or
 * folio meanwhile.
 */
export function ChargeWaiting({
  shown,
  unread,
  refusal,
  charging,
  pending,
  onEdit,
}: ChargeWaitingProps) {
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const heading = useFocusWhenLost<HTMLHeadingElement>();
  const left = secondsLeft(shown, useSeconds());
  const id = useId();
  const { charge, amount, method } = shown;
  const { codeRefusal, cancelRefusal } = charging;
  const label = METHOD_LABEL[method];
  const action = charge?.action;
  const isCard = method === "card";
  const form = isCard ? cardForm(charge) : null;
  const codeError = problem ?? codeRefusal?.fields["code"];

  const enterCode = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (code.trim()) {
      charging.enterCode({ chargeId: shown.id, code: code.trim() });
      return;
    }
    setProblem("Enter the code the guest received");
    document.getElementById(`${id}-code`)?.focus();
  };

  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-md bg-preparing-soft px-3.5 py-3">
        <h3
          ref={heading}
          id={id}
          tabIndex={-1}
          className="text-lg font-bold text-preparing outline-none"
        >
          {isCard ? "Waiting for the card payment" : "Waiting for guest to approve"}
        </h3>
        <p className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span>
            {label}
            {charge?.phoneMasked && ` · ${charge.phoneMasked}`}
          </span>{" "}
          <Money amount={santim(amount)} className="text-xl font-bold" />
        </p>
        <p>{guestTask(shown)}</p>
        {action?.kind === "payment_code" && (
          <p className="text-center text-2xl font-bold tracking-widest break-all">{action.code}</p>
        )}
        <p className="text-sm text-muted-foreground">
          {left > 0 ? `${clockText(left)} left.` : "The time is over. Checking for an answer."}{" "}
          {isCard
            ? "It is paid only once the provider confirms it, whatever the card form shows."
            : `It is paid only once ${label} confirms it, whatever the guest's phone shows.`}
        </p>
      </div>
      {form && typeof form === "object" && (
        // A link that is tapped: phones block a tab that a script opens after a request.
        <a
          href={form.url}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            buttonVariants({ variant: "ready", size: "lg" }),
            "focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          Open the card form <span className="sr-only">(new tab)</span>
        </a>
      )}
      {action?.kind === "otp" && (
        <form aria-label="Code" noValidate onSubmit={enterCode} className="flex flex-col gap-3">
          <Field id={`${id}-code`} label="Code from the guest" error={codeError}>
            <Input
              id={`${id}-code`}
              autoComplete="off"
              inputMode="numeric"
              maxLength={8}
              value={code}
              onChange={(event) => {
                // What is being sent can't be changed.
                if (pending) return;
                setCode(event.target.value);
                setProblem(null);
                onEdit();
              }}
              {...invalid(`${id}-code`, codeError)}
            />
          </Field>
          <Button type="submit" variant="ready" size="lg" aria-disabled={pending}>
            Confirm the code
          </Button>
          <FormAlert>{codeRefusal && !codeError && codeRefusal.message}</FormAlert>
        </form>
      )}
      <Button
        type="button"
        variant="outline"
        size="lg"
        // Not `disabled`, which would drop the keyboard's focus.
        aria-disabled={pending}
        onClick={() => {
          if (pending) return;
          onEdit();
          charging.cancel(shown.id);
        }}
      >
        Cancel the charge
      </Button>
      <FormAlert>{cancelRefusal?.message ?? refusal?.message ?? unread}</FormAlert>
    </section>
  );
}
