"use client";

import type { Folio } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import type { Refusal } from "@/shared/api-refusal";
import { ChargeFailed } from "@/shared/charge-failed.client";
import { ChargeWaiting } from "@/shared/charge-waiting.client";
import { methodDown } from "@/shared/charges";
import { Choice, FormAlert, FormNote } from "@/shared/form-parts.client";
import { Field, invalid } from "@/shared/panel-form.client";
import { isCharged, MANUAL_METHODS, METHOD_LABEL } from "@/shared/payment-methods";
import type { FolioCharging } from "../hooks/use-folio";
import {
  amountText,
  chargeTargetOf,
  FOLIO_ENTRIES,
  folioChargeOf,
  readFolioPayment,
  type FolioPaymentDraft,
  type FolioPaymentField,
  type FolioPaymentProblems,
  type SentFolioPayment,
} from "../view-models/folio";

interface FolioPaymentFormProps {
  folio: Folio;
  /** What the choice of methods asks. */
  legend: string;
  draft: FolioPaymentDraft;
  /** A card's typed reference needs a reason: a provider is set for it (DEC-0043). */
  cardReason: boolean;
  charging: FolioCharging;
  /** Why staff's own payment was not taken. */
  refusal: Refusal | null;
  pending: boolean;
  /** No answer came to the last one: only the very same request may go again. */
  unanswered: boolean;
  onEdit: (change: Partial<FolioPaymentDraft>) => void;
  onSend: (payment: SentFolioPayment) => void;
  onSendAgain: () => void;
}

const FIELDS: readonly FolioPaymentField[] = ["amount", "phone", "reference", "reason"];

/**
 * How the folio is paid (EPIC-06/D17): cash, a charge to the guest's phone,
 * card on the provider's form or with its POS reference typed in, or by hand,
 * for any amount up to the balance and with no tip. While a charge waits,
 * that is shown instead.
 */
export function FolioPaymentForm({
  folio,
  legend,
  draft,
  cardReason,
  charging,
  refusal: takingRefusal,
  pending,
  unanswered,
  onEdit,
  onSend,
  onSendAgain,
}: FolioPaymentFormProps) {
  const [problems, setProblems] = useState<FolioPaymentProblems>({});
  const id = useId();
  const { entry } = draft;
  const locked = pending || unanswered;
  const { shown, unread } = charging.of(chargeTargetOf(folio));
  const charge = folioChargeOf(folio, shown);
  // One that got no answer is said by itself, under the form.
  const refusal = unanswered ? null : (charging.startRefusal ?? takingRefusal);

  if (charge?.state === "waiting") {
    return (
      <ChargeWaiting
        key={charge.id}
        shown={charge}
        unread={unread}
        refusal={refusal}
        charging={charging}
        pending={pending}
        onEdit={() => onEdit({})}
      />
    );
  }
  if (charge?.state === "confirmed") {
    const by = charge.method === "card" ? "The card provider" : METHOD_LABEL[charge.method];
    return <p className="font-semibold">{by} confirmed the payment.</p>;
  }
  if (!locked && folio.status === "closed") {
    return <FormNote key="closed">The folio is closed, so no payment can be taken.</FormNote>;
  }
  if (!locked && folio.balance === 0) {
    return <FormNote key="settled">Nothing is due on the folio now.</FormNote>;
  }

  const failed = charge?.state === "ended" ? charge.charge : null;
  const down = methodDown(failed, charging.unavailable, entry);

  const edit = (change: Partial<FolioPaymentDraft>) => {
    if (locked) return;
    setProblems({});
    onEdit(change);
  };
  /** Another way to pay, from a button that goes once it is tapped. */
  const changeTo = (change: Partial<FolioPaymentDraft>) => {
    if (locked) return;
    flushSync(() => edit(change));
    document.getElementById(`${id}-reference`)?.focus();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (unanswered) {
      onSendAgain();
      return;
    }
    const { sent, problems: wrong } = readFolioPayment(draft, folio.balance, cardReason);
    if (sent) {
      onSend(sent);
      return;
    }
    setProblems(wrong);
    const first = FIELDS.find((field) => wrong[field]);
    if (first) document.getElementById(`${id}-${first}`)?.focus();
  };

  const isShown: Record<FolioPaymentField, boolean> = {
    amount: true,
    phone: isCharged(entry) && entry !== "card",
    reference: entry === "manual" || entry === "pos",
    reason: entry === "manual" || (entry === "pos" && cardReason),
  };
  // Said by the fields they name; anything else is said under the form.
  const message =
    refusal && !FIELDS.some((field) => isShown[field] && refusal.fields[field])
      ? refusal.message
      : null;

  const input = (field: FolioPaymentField, label: string, maxLength: number, hint?: string) => {
    if (!isShown[field]) return null;
    const error = problems[field] ?? refusal?.fields[field];
    const inputId = `${id}-${field}`;
    return (
      <Field id={inputId} label={label} error={error}>
        <Input
          id={inputId}
          autoComplete="off"
          inputMode={field === "amount" ? "decimal" : field === "phone" ? "tel" : undefined}
          maxLength={maxLength}
          readOnly={locked}
          value={draft[field] ?? amountText(folio.balance)}
          onChange={(event) => edit({ [field]: event.target.value })}
          {...invalid(inputId, error)}
        />
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </Field>
    );
  };

  // With the provider down it is the first thing offered.
  const referenceFirst = down === "card" && entry === "card";
  const typeReferenceButton = (
    <Button
      type="button"
      variant={referenceFirst ? "ready" : "outline"}
      size={referenceFirst ? "lg" : "default"}
      aria-disabled={locked}
      onClick={() => changeTo({ entry: "pos" })}
    >
      Type the POS reference
    </Button>
  );

  return (
    <form aria-label="Take a payment" noValidate onSubmit={submit} className="flex flex-col gap-4">
      {failed && <ChargeFailed key={failed.id} charge={failed} target="The folio" />}
      <Choice
        legend={legend}
        name={`${id}-entry`}
        options={FOLIO_ENTRIES}
        chosen={entry === "pos" ? "card" : entry}
        onChoose={(next) => edit({ entry: next, ...(isCharged(next) && { method: next }) })}
      />
      {entry === "manual" && (
        <>
          <p className="text-sm text-muted-foreground">
            For when the provider or the POS is down. Admin reviews every payment entered by hand.
          </p>
          <Choice
            legend="Method"
            name={`${id}-method`}
            options={MANUAL_METHODS.map((method) => ({
              value: method,
              label: METHOD_LABEL[method],
            }))}
            chosen={draft.method}
            onChoose={(method) => edit({ method })}
          />
        </>
      )}
      {entry === "card" && (
        <p className="text-sm text-muted-foreground">
          The provider&apos;s card form opens on this device, and the guest enters their card there.
        </p>
      )}
      {input("amount", "Amount (ETB)", 20, "The balance due, or a part of it.")}
      {isCharged(entry) &&
        input(
          "phone",
          "Guest's phone number",
          20,
          `${METHOD_LABEL[entry]} asks the guest to approve the payment on this phone.`,
        )}
      {input("reference", entry === "pos" ? "POS approval reference" : "Reference", 100)}
      {input("reason", entry === "pos" ? "Why is it typed in?" : "Why by hand?", 200)}
      {referenceFirst && typeReferenceButton}
      <Button
        type="submit"
        variant={referenceFirst ? "outline" : "ready"}
        size="lg"
        // Not `disabled`, which would drop the keyboard's focus.
        aria-disabled={pending}
      >
        {pending
          ? isCharged(entry)
            ? "Sending…"
            : "Recording…"
          : unanswered || (failed && failed.method === entry)
            ? "Try again"
            : isCharged(entry)
              ? "Charge"
              : "Record payment"}
      </Button>
      <FormAlert>
        {!pending && unanswered
          ? "No answer came, so the payment may have gone through already. Try again: nothing is taken twice."
          : message}
      </FormAlert>
      {entry === "pos" ? (
        <Button
          type="button"
          variant="outline"
          aria-disabled={locked}
          onClick={() => edit({ entry: "card" })}
        >
          Use the card form instead
        </Button>
      ) : (
        !referenceFirst &&
        (entry === "card" || (down === "card" && entry !== "manual")) &&
        typeReferenceButton
      )}
      {down && down !== "card" && entry !== "manual" && (
        <Button
          type="button"
          variant="outline"
          aria-disabled={locked}
          onClick={() => changeTo({ entry: "manual", method: down })}
        >
          Enter {METHOD_LABEL[down]} by hand
        </Button>
      )}
    </form>
  );
}
