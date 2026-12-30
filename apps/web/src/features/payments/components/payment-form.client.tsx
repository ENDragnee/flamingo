"use client";

import type { BillPart } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Money } from "@waldo/ui/components/money";
import { useId, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import type { Refusal } from "@/shared/api-refusal";
import { Field, invalid } from "@/shared/panel-form.client";
import type { Charging } from "../hooks/use-charge";
import { readCharge, type SentCharge } from "../view-models/charges";
import {
  ENTRIES,
  isCharged,
  MANUAL_METHODS,
  METHOD_LABEL,
  readPayment,
  readTip,
  type ManualMethod,
  type PaymentField,
  type PaymentProblems,
  type SentPayment,
  type TypedPayment,
} from "../view-models/payments";
import { ChargeFailed } from "./charge-failed.client";
import { ChargeWaiting } from "./charge-waiting.client";
import { Choice, FormAlert } from "./form-parts.client";

interface PaymentFormProps {
  part: BillPart;
  /** The bill has other parts, so this one does not close it. */
  isSplit: boolean;
  /** The bill's owner, who gets the tip whoever takes the payment. */
  owner: string;
  pending: boolean;
  refusal: Refusal | null;
  charging: Charging;
  onEdit: () => void;
  onPay: (payment: SentPayment) => void;
  onCharge: (charge: Omit<SentCharge, "after">) => void;
}

const FIELDS: readonly PaymentField[] = ["phone", "reference", "reason", "tip"];

/**
 * How one part is paid: cash, a charge to the guest's phone, card on the
 * provider's form or with its POS reference typed in, or by hand, with an
 * optional tip. While a charge waits that is shown instead, and what was typed
 * stays for another try.
 */
export function PaymentForm({
  part,
  isSplit,
  owner,
  pending,
  refusal: paymentRefusal,
  charging,
  onEdit,
  onPay,
  onCharge,
}: PaymentFormProps) {
  const { shown: charge, unread } = charging.of(part);
  const [typed, setTyped] = useState<TypedPayment>(() => {
    // The sheet was opened on a charge: another try is by the same method.
    const last = charge?.state === "ended" ? charge.charge.method : part.pendingCharge?.method;
    const method = last && isCharged(last) ? last : null;
    return {
      entry: method ?? "counter",
      method: method ?? "telebirr",
      phone: "",
      tip: "",
      reference: "",
      reason: "",
    };
  });
  const [problems, setProblems] = useState<PaymentProblems>({});
  // Only the API knows that a provider is set for Card; once it says so, the
  // reason stays asked for.
  const [cardReason, setCardReason] = useState(false);
  if (typed.entry === "pos" && paymentRefusal?.fields["reason"] && !cardReason) setCardReason(true);
  const id = useId();
  const { entry } = typed;
  const refusal = charging.startRefusal ?? paymentRefusal;
  const { id: partId, amountDue } = part;
  const tip = readTip(typed.tip) ?? 0;

  const edit = (change: Partial<TypedPayment>) => {
    // What is being sent can't be changed.
    if (pending) return;
    setTyped((before) => ({ ...before, ...change }));
    setProblems({});
    onEdit();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    let read: { problems: PaymentProblems };
    if (isCharged(entry)) {
      const charged = readCharge(typed, entry);
      if ("body" in charged) {
        onCharge({ partId, body: charged.body });
        return;
      }
      read = charged;
    } else {
      const taken = readPayment({ ...typed, entry }, cardReason);
      if ("body" in taken) {
        onPay({ partId, amountDue, body: taken.body });
        return;
      }
      read = taken;
    }
    setProblems(read.problems);
    const first = FIELDS.find((field) => read.problems[field]);
    if (first) document.getElementById(`${id}-${first}`)?.focus();
  };

  const enterByHand = (method: ManualMethod) => {
    if (pending) return;
    // The button that was tapped goes.
    flushSync(() => edit({ entry: "manual", method }));
    document.getElementById(`${id}-reference`)?.focus();
  };

  /** Card without its provider: always there, because only the API knows if one is set (DEC-0043). */
  const typeReference = () => {
    if (pending) return;
    flushSync(() => edit({ entry: "pos" }));
    document.getElementById(`${id}-reference`)?.focus();
  };

  const input = (field: PaymentField, label: string, maxLength: number, hint?: string) => {
    const error = problems[field] ?? refusal?.fields[field];
    const inputId = `${id}-${field}`;
    return (
      <Field id={inputId} label={label} error={error}>
        <Input
          id={inputId}
          autoComplete="off"
          inputMode={field === "tip" ? "decimal" : field === "phone" ? "tel" : undefined}
          maxLength={maxLength}
          value={typed[field]}
          onChange={(event) => edit({ [field]: event.target.value })}
          {...invalid(inputId, error)}
        />
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </Field>
    );
  };

  // Said by the fields they name; anything else is said under the form.
  const shown = FIELDS.filter(
    (field) =>
      field === "tip" ||
      (field === "phone" && isCharged(entry) && entry !== "card") ||
      (field === "reference" && (entry === "manual" || entry === "pos")) ||
      (field === "reason" && (entry === "manual" || (entry === "pos" && cardReason))),
  );
  const message = refusal && !shown.some((field) => refusal.fields[field]) ? refusal.message : null;

  if (charge?.state === "waiting") {
    return (
      <ChargeWaiting
        key={charge.id}
        shown={charge}
        unread={unread}
        refusal={refusal}
        charging={charging}
        pending={pending}
        onEdit={onEdit}
      />
    );
  }
  if (charge?.state === "confirmed") {
    const by = charge.method === "card" ? "The card provider" : METHOD_LABEL[charge.method];
    return <p className="font-semibold">{by} confirmed the payment.</p>;
  }
  const failed = charge?.state === "ended" ? charge.charge : null;
  // The method that can't be charged now, whichever way the API said so.
  const down =
    failed?.failure === "provider_unavailable"
      ? failed.method
      : charging.unavailable && isCharged(entry)
        ? entry
        : null;

  // With the provider down it is the first thing offered.
  const referenceFirst = down === "card" && entry === "card";
  const typeReferenceButton = (
    <Button
      type="button"
      variant={referenceFirst ? "ready" : "outline"}
      size={referenceFirst ? "lg" : "default"}
      aria-disabled={pending}
      onClick={typeReference}
    >
      Type the POS reference
    </Button>
  );

  if (amountDue === 0) {
    return (
      <form
        aria-label="Payment"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!pending) {
            onPay({ partId, amountDue, body: { entry: "counter", method: "cash" } });
          }
        }}
      >
        <p>{isSplit ? "There is nothing to pay on this part." : "There is nothing to pay."}</p>
        <Button type="submit" variant="ready" size="lg" aria-disabled={pending}>
          {pending ? "Closing…" : isSplit ? "Close this part" : "Close the bill"}
        </Button>
        <FormAlert>{refusal?.message}</FormAlert>
      </form>
    );
  }

  return (
    <form aria-label="Payment" noValidate onSubmit={submit} className="flex flex-col gap-4">
      {failed && <ChargeFailed key={failed.id} charge={failed} isSplit={isSplit} />}
      <Choice
        legend="How does the guest pay?"
        name={`${id}-entry`}
        options={ENTRIES.map((one) => ({ value: one.entry, label: one.label }))}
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
            chosen={typed.method}
            onChoose={(method) => edit({ method })}
          />
        </>
      )}
      {entry === "card" && (
        <p className="text-sm text-muted-foreground">
          The provider&apos;s card form opens on this device, and the guest enters their card there.
        </p>
      )}
      {shown.includes("phone") &&
        isCharged(entry) &&
        input(
          "phone",
          "Guest's phone number",
          20,
          `${METHOD_LABEL[entry]} asks the guest to approve the payment on this phone.`,
        )}
      {shown.includes("reference") &&
        input("reference", entry === "pos" ? "POS approval reference" : "Reference", 100)}
      {shown.includes("reason") &&
        input("reason", entry === "pos" ? "Why is it typed in?" : "Why by hand?", 200)}
      {input("tip", "Tip (ETB), optional", 20, `Goes to ${owner}.`)}
      <p className="flex items-baseline justify-between gap-3 border-t pt-3 font-semibold">
        <span>To take from the guest</span>
        <Money amount={santim(amountDue + tip)} className="text-xl font-bold" />
      </p>
      {referenceFirst && typeReferenceButton}
      <Button
        type="submit"
        variant={referenceFirst ? "outline" : "ready"}
        size="lg"
        // Not `disabled`, which would drop the keyboard's focus.
        aria-disabled={pending}
      >
        {isCharged(entry)
          ? pending
            ? "Sending…"
            : failed?.method === entry
              ? "Try again"
              : "Charge"
          : pending
            ? "Recording…"
            : "Record payment"}
      </Button>
      <FormAlert>{message}</FormAlert>
      {entry === "pos" ? (
        <Button
          type="button"
          variant="outline"
          aria-disabled={pending}
          onClick={() => edit({ entry: "card" })}
        >
          Use the card form instead
        </Button>
      ) : (
        !referenceFirst &&
        (entry === "card" || (down === "card" && entry !== "manual")) &&
        typeReferenceButton
      )}
      {down && down !== "card" && entry !== "manual" && isCharged(down) && (
        <Button
          type="button"
          variant="outline"
          aria-disabled={pending}
          onClick={() => enterByHand(down)}
        >
          Enter {METHOD_LABEL[down]} by hand
        </Button>
      )}
    </form>
  );
}
