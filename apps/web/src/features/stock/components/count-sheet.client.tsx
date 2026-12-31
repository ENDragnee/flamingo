"use client";

import type { StockItem } from "@waldo/api-client";
import { MAX_STOCK_REASON } from "@waldo/contracts";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Sheet } from "@waldo/ui/components/sheet";
import { useId, useState, type FormEvent } from "react";
import { useFocusProblem } from "@/shared/focus-problem.client";
import { FormAlert, FormNote } from "@/shared/form-parts.client";
import { Field, invalid } from "@/shared/panel-form.client";
import { useStockCount, type OnSaved } from "../hooks/use-stock-writes";
import {
  countedUnits,
  differenceText,
  EMPTY_COUNT,
  movedText,
  movedTo,
  onHandText,
  readCount,
  unitWord,
  type CountDraft,
  type Problems,
} from "../view-models/movements";
import { messageBeside } from "../view-models/refusals";
import { packsWord } from "../view-models/stock";

interface CountSheetProps {
  /** The item as it is now, or `null` while the sheet is closed. */
  item: StockItem | null;
  /** Finds what gets the focus once it is closed. */
  finalFocus: () => HTMLElement | null;
  onClose: () => void;
  onSaved: OnSaved;
}

/** "Count" on a stock item (FEATURE-0908, task 8.2; EPIC-09/D13). */
export function CountSheet({ item, finalFocus, onClose, onSaved }: CountSheetProps) {
  const counting = useStockCount(onSaved);
  const close = () => {
    // Whether it went through is about to be known.
    if (counting.pending) return;
    counting.clear();
    onClose();
  };
  return (
    <Sheet
      open={item !== null}
      title="Count"
      description={item?.name}
      finalFocus={finalFocus}
      onClose={close}
    >
      {item && <CountForm key={item.id} item={item} counting={counting} onCancel={close} />}
    </Sheet>
  );
}

interface CountFormProps {
  item: StockItem;
  counting: ReturnType<typeof useStockCount>;
  onCancel: () => void;
}

function CountForm({ item, counting, onCancel }: CountFormProps) {
  const { pending, refusal, error } = counting;
  const [draft, setDraft] = useState<CountDraft>(EMPTY_COUNT);
  /** On hand when the count began, whatever the list says since: what moved after it is asked about. */
  const [seen, setSeen] = useState(item.onHand);
  const [found, setFound] = useState<Problems | null>(null);
  /** The stock moved meanwhile: the count waits for a yes to this amount. */
  const moved = movedTo(error);
  const expected = moved ?? seen;
  const form = useFocusProblem(found ?? (refusal && moved === null ? error : null));
  const id = useId();

  const counted = countedUnits(draft, item);
  const problems: Problems = { ...refusal?.fields, ...found };
  const asksReason = (counted !== null && counted !== expected) || Boolean(problems["reason"]);

  const edit = (change: Partial<CountDraft>) => {
    if (pending) return;
    setDraft((before) => ({ ...before, ...change }));
    setFound(null);
    // The question stays until it is answered.
    if (moved === null) counting.clear();
  };

  /** Sends the count as one that started from `expected`. */
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const read = readCount(draft, item, expected);
    setFound(read.problems ?? null);
    if (!read.count) return;
    setSeen(expected);
    counting.send(read.count);
  };

  const countAgain = () => {
    setSeen(expected);
    setDraft((before) => ({ ...before, packs: "", units: "" }));
    setFound(null);
    counting.clear();
  };

  const amountProps = (field: "packs" | "units") => ({
    id: `${id}-${field}`,
    inputMode: "numeric" as const,
    autoComplete: "off",
    readOnly: pending || moved !== null,
    value: draft[field],
    onChange: (event: { target: { value: string } }) => edit({ [field]: event.target.value }),
  });
  const inPacks = item.packSize !== null && item.packLabel !== null;
  return (
    <form
      ref={form}
      aria-label="Count"
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      <p>
        Expected on hand: <b>{onHandText(expected, item)}</b>
      </p>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-end gap-3">
          {inPacks && (
            <Field
              id={`${id}-packs`}
              label={`Full ${packsWord(item.packLabel!)}`}
              error={undefined}
              className="flex-1"
            >
              <Input {...amountProps("packs")} {...invalid(`${id}-units`, problems["counted"])} />
            </Field>
          )}
          <Field
            id={`${id}-units`}
            label={inPacks ? `And ${unitWord(item.unit)}` : `Amount found (${unitWord(item.unit)})`}
            error={undefined}
            className="flex-1"
          >
            <Input {...amountProps("units")} {...invalid(`${id}-units`, problems["counted"])} />
          </Field>
        </div>
        {problems["counted"] && (
          <p id={`${id}-units-error`} className="text-sm font-medium text-destructive">
            {problems["counted"]}
          </p>
        )}
        {counted !== null && (
          <p className="text-sm text-muted-foreground">
            {differenceText(counted, expected, item.unit)}
          </p>
        )}
      </div>
      {asksReason && (
        <Field id={`${id}-reason`} label="Why does the count differ?" error={problems["reason"]}>
          <Input
            id={`${id}-reason`}
            autoComplete="off"
            maxLength={MAX_STOCK_REASON}
            readOnly={pending}
            value={draft.reason}
            onChange={(event) => edit({ reason: event.target.value })}
            {...invalid(`${id}-reason`, problems["reason"])}
          />
        </Field>
      )}
      {moved === null ? (
        <>
          <FormAlert>{messageBeside(refusal, ["counted", "reason"])}</FormAlert>
          <div className="flex gap-2">
            <Button type="button" variant="outline" aria-disabled={pending} onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" className="flex-1" aria-disabled={pending}>
              {pending ? "Saving…" : "Save count"}
            </Button>
          </div>
        </>
      ) : (
        // Its own buttons, so a second tap on "Save count" is no yes.
        <div key="moved" className="flex flex-col gap-3">
          <FormNote>{movedText(moved, item.unit)}</FormNote>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={countAgain}>
              Count again
            </Button>
            <Button type="submit" className="flex-1">
              Save anyway
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}
