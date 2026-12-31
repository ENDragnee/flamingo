"use client";

import type { Bill } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Sheet } from "@waldo/ui/components/sheet";
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { FormAlert } from "@/shared/form-parts.client";
import type { Refusal } from "@/shared/api-refusal";
import { Field, invalid } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useVoidBill } from "../hooks/use-payment";
import { closedText, voidedText, voidEffects } from "../view-models/void";

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

interface VoidBillProps {
  bill: Bill;
  /** Its table's label, or the tab's name. */
  name: string;
}

/**
 * "Void bill" on a bill's own screen (FEATURE-0405, task 5.2; EPIC-04/D6,
 * D15), for whoever may: it asks for the reason and says what a void does
 * before it is sent. It outlives the open bill, to say what became of it.
 */
export function VoidBill({ bill, name }: VoidBillProps) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState(NOTHING_YET);
  // The button is gone once the bill is voided, so focus comes back to its place.
  const place = useRef<HTMLDivElement>(null);
  const { send, clear, pending, refusal } = useVoidBill(bill.id, {
    doneText: voidedText(bill.kind, name),
    onOutcome: (next) => {
      setOutcome(next);
      if (next.done) setOpen(false);
    },
  });
  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(
    () => () => {
      setOpen(false);
      setOutcome(NOTHING_YET);
    },
    [],
  );

  const reset = () => {
    setOutcome(NOTHING_YET);
    clear();
  };
  const close = () => {
    // Whether it went through is about to be known.
    if (pending) return;
    reset();
    setOpen(false);
  };

  return (
    <div ref={place} tabIndex={-1} className="flex flex-col gap-2 outline-none">
      <output className="text-sm font-semibold text-ready empty:hidden">{outcome.done}</output>
      {bill.status === "open" && !outcome.done && (
        <Button type="button" variant="destructive" onClick={() => setOpen(true)}>
          Void bill
        </Button>
      )}
      <Sheet
        open={open}
        title={`Void the bill, ${name}?`}
        description={`Bill #${bill.number} · ${bill.owner.name}`}
        finalFocus={place}
        onClose={close}
      >
        <VoidForm
          bill={bill}
          pending={pending}
          refusal={outcome.refusal ? { message: outcome.refusal, fields: {} } : refusal}
          onEdit={reset}
          onBack={close}
          onVoid={(reason) => {
            if (pending) return;
            reset();
            send({ reason });
          }}
        />
      </Sheet>
    </div>
  );
}

interface VoidFormProps {
  bill: Bill;
  pending: boolean;
  refusal: Refusal | null;
  onEdit: () => void;
  onBack: () => void;
  onVoid: (reason: string) => void;
}

function VoidForm({ bill, pending, refusal, onEdit, onBack, onVoid }: VoidFormProps) {
  const [typed, setTyped] = useState("");
  const [missing, setMissing] = useState(false);
  const status = useRef<HTMLParagraphElement>(null);
  const id = useId();
  const closed = closedText(bill.status);

  // The form that had the focus is gone.
  useLayoutEffect(() => {
    if (closed) status.current?.focus();
  }, [closed]);

  if (closed) {
    return (
      <>
        <FormAlert>{refusal?.message}</FormAlert>
        <p ref={status} tabIndex={-1} className="font-semibold outline-none">
          {closed}
        </p>
      </>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const reason = typed.trim();
    if (reason) {
      onVoid(reason);
      return;
    }
    setMissing(true);
    document.getElementById(id)?.focus();
  };
  const refused = refusal?.fields["reason"];
  const error = missing ? "Say why the bill is voided" : refused;

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <div className="rounded-md bg-destructive-soft px-3.5 py-3">
        <ul className="list-disc pl-5">
          {voidEffects(bill.kind).map((effect) => (
            <li key={effect}>{effect}</li>
          ))}
        </ul>
        <p className="mt-2 font-semibold text-destructive">This can&apos;t be undone.</p>
      </div>
      <Field id={id} label="Reason" error={error}>
        <Input
          id={id}
          {...invalid(id, error)}
          autoComplete="off"
          maxLength={200}
          required
          value={typed}
          onChange={({ target: { value } }) => {
            // What is being sent can't be changed.
            if (pending) return;
            setTyped(value);
            setMissing(false);
            onEdit();
          }}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="lg" aria-disabled={pending} onClick={onBack}>
          Keep the bill
        </Button>
        {/* Not `disabled`, which would drop the keyboard's focus. */}
        <Button
          type="submit"
          variant="destructive"
          size="lg"
          className="flex-1"
          aria-disabled={pending}
        >
          {pending ? "Voiding…" : "Void this bill"}
        </Button>
      </div>
      <FormAlert>{!refused && refusal?.message}</FormAlert>
    </form>
  );
}
