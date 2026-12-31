"use client";

import type { StockItem } from "@waldo/api-client";
import { MAX_STOCK_REASON } from "@waldo/contracts";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Sheet } from "@waldo/ui/components/sheet";
import { useId, useState, type FormEvent } from "react";
import { useFocusProblem } from "@/shared/focus-problem.client";
import { Choice, FormAlert } from "@/shared/form-parts.client";
import { Field, invalid } from "@/shared/panel-form.client";
import { useStockAmount, type OnSaved } from "../hooks/use-stock-writes";
import {
  amountIn,
  emptyAmount,
  packsHint,
  readAmount,
  unitWord,
  WASTE_REASONS,
  type AmountDraft,
  type AmountKind,
  type Problems,
} from "../view-models/movements";
import { messageBeside } from "../view-models/refusals";
import { amountText, packsWord } from "../view-models/stock";

const WORDS = {
  waste: { title: "Log waste", save: "Log waste", again: "it may be logged already" },
  receive: { title: "Receive", save: "Save delivery", again: "it may be saved already" },
} as const;

const asChoice = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

const REASONS = WASTE_REASONS.map((value) => ({ value, label: value }));

interface AmountSheetProps {
  kind: AmountKind;
  /** The item as it is now, or `null` while the sheet is closed. */
  item: StockItem | null;
  /** Finds what gets the focus once it is closed. */
  finalFocus: () => HTMLElement | null;
  onClose: () => void;
  onSaved: OnSaved;
}

/** "Log waste" or "Receive" on a stock item (FEATURE-0908, task 8.2; EPIC-09/D13). */
export function AmountSheet({ kind, item, finalFocus, onClose, onSaved }: AmountSheetProps) {
  const writing = useStockAmount(onSaved);
  const close = () => {
    // Whether it went through is about to be known.
    if (writing.pending) return;
    if (!writing.unanswered) writing.clear();
    onClose();
  };
  return (
    <Sheet
      open={item !== null}
      title={WORDS[kind].title}
      description={item && `${item.name}, ${amountText(item.onHand, item.unit)} on hand`}
      finalFocus={finalFocus}
      onClose={close}
    >
      {item && (
        <AmountForm key={item.id} kind={kind} item={item} writing={writing} onCancel={close} />
      )}
    </Sheet>
  );
}

interface AmountFormProps {
  kind: AmountKind;
  item: StockItem;
  writing: ReturnType<typeof useStockAmount>;
  onCancel: () => void;
}

function AmountForm({ kind, item, writing, onCancel }: AmountFormProps) {
  const { pending, sent, error } = writing;
  const mine = sent?.amount.itemId === item.id;
  // No answer came: only the very same request may go again.
  const unanswered = mine && writing.unanswered;
  // Opened again after no answer, it still holds what was sent.
  const [draft, setDraft] = useState<AmountDraft>(() =>
    unanswered && sent ? sent.draft : emptyAmount(kind),
  );
  const [found, setFound] = useState<Problems | null>(null);
  const refusal = mine && !unanswered ? writing.refusal : null;
  const form = useFocusProblem(found ?? (refusal ? error : null));
  const id = useId();
  const locked = pending || unanswered;
  const words = WORDS[kind];
  const problems: Problems = { ...refusal?.fields, ...found };
  const typesText = kind === "receive" || draft.preset === "Other";

  const edit = (change: Partial<AmountDraft>) => {
    if (locked) return;
    setDraft((before) => ({ ...before, ...change }));
    setFound(null);
    writing.clear();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (unanswered && sent) {
      writing.send(sent.amount, sent.draft);
      return;
    }
    const read = readAmount(kind, draft, item);
    setFound(read.problems ?? null);
    if (read.amount) writing.send(read.amount, draft);
  };

  const inPacks = amountIn(draft, item) === "packs";
  const hint = packsHint(draft, item);
  const textError = problems[kind === "waste" ? "reason" : "note"];
  return (
    <form
      ref={form}
      aria-label={words.title}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      {item.packSize !== null && item.packLabel && (
        <Choice
          legend="Amount in"
          name={`${id}-in`}
          options={[
            { value: "packs", label: asChoice(packsWord(item.packLabel)) },
            { value: "units", label: item.unit === "piece" ? "Pieces" : item.unit },
          ]}
          chosen={draft.in}
          onChoose={(value) => edit({ in: value })}
          error={problems["in"]}
        />
      )}
      <Field
        id={`${id}-quantity`}
        label={`How many ${inPacks && item.packLabel ? packsWord(item.packLabel) : unitWord(item.unit)}?`}
        error={problems["quantity"]}
      >
        <Input
          id={`${id}-quantity`}
          inputMode="numeric"
          autoComplete="off"
          readOnly={locked}
          value={draft.quantity}
          onChange={(event) => edit({ quantity: event.target.value })}
          {...invalid(`${id}-quantity`, problems["quantity"])}
        />
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </Field>
      {kind === "waste" && (
        <Choice
          legend="Why was it wasted?"
          name={`${id}-reason`}
          options={REASONS}
          chosen={draft.preset}
          onChoose={(preset) => edit({ preset })}
          error={typesText ? undefined : textError}
        />
      )}
      {typesText && (
        <Field
          id={`${id}-text`}
          label={kind === "waste" ? "The reason" : "Note (optional)"}
          error={textError}
        >
          <Input
            id={`${id}-text`}
            autoComplete="off"
            maxLength={MAX_STOCK_REASON}
            readOnly={locked}
            value={draft.text}
            onChange={(event) => edit({ text: event.target.value })}
            {...invalid(`${id}-text`, textError)}
          />
        </Field>
      )}
      <FormAlert>
        {!pending && unanswered
          ? `No answer came, so ${words.again}. Check the connection, then try again: nothing is saved twice.`
          : messageBeside(refusal, [
              "quantity",
              kind === "waste" ? "reason" : "note",
              ...(item.packSize === null ? [] : ["in"]),
            ])}
      </FormAlert>
      <div className="flex gap-2">
        <Button type="button" variant="outline" aria-disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" className="flex-1" aria-disabled={pending}>
          {pending ? "Saving…" : unanswered ? "Try again" : words.save}
        </Button>
      </div>
    </form>
  );
}
