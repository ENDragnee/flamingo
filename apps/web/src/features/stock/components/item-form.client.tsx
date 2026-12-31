"use client";

import type { StockItem } from "@waldo/api-client";
import { MAX_PACK_LABEL, MAX_STOCK_CATEGORY, MAX_STOCK_NAME } from "@waldo/contracts";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useFocusProblem } from "@/shared/focus-problem.client";
import { Choice, FormAlert } from "@/shared/form-parts.client";
import { Field, invalid, SETUP_BUTTON_CLASSES } from "@/shared/panel-form.client";
import type { useSaveItem } from "../hooks/use-stock-writes";
import {
  isItemChanged,
  itemChanges,
  itemDraft,
  newItemDraft,
  readItem,
  savedMeanwhileText,
  type ItemDraft,
} from "../view-models/item-form";
import { unitWord, type Problems } from "../view-models/movements";
import { isChangedElsewhere, messageBeside } from "../view-models/refusals";
import { STATIONS } from "../view-models/stock";

const UNITS = [
  { value: "ml", label: "ml" },
  { value: "g", label: "g" },
  { value: "piece", label: "Pieces" },
] as const;

const FIELDS = [
  "name",
  "station",
  "category",
  "unit",
  "packSize",
  "packLabel",
  "lowAt",
  "lossPercent",
] as const satisfies readonly (keyof ItemDraft)[];

interface ItemFormProps {
  /** The item as it is now; `null` adds one. */
  item: StockItem | null;
  /** Someone else archived it while it was open here. */
  gone: boolean;
  /** Where a new item starts. */
  station: StockItem["station"];
  /** The categories in use, offered while typing. */
  categories: readonly string[];
  saving: ReturnType<typeof useSaveItem>;
  onCancel: () => void;
}

/**
 * Adds or edits a stock item (FEATURE-0908, task 8.2; EPIC-09/D12). It holds
 * no sheet of its own, so any may show it.
 */
export function ItemForm({ item, gone, station, categories, saving, onCancel }: ItemFormProps) {
  const { pending, refusal, error } = saving;
  /** What was typed, and the item it was typed over. The other fields follow the saved item. */
  const [typed, setTyped] = useState<{ fields: Partial<ItemDraft>; over: StockItem | null }>({
    fields: {},
    over: null,
  });
  const [newIn] = useState(station);
  const [found, setFound] = useState<Problems | null>(null);
  const form = useFocusProblem(found ?? (refusal ? error : null));
  const id = useId();

  const lost = isChangedElsewhere(error);
  // Once they were told, saving again is over the item as it is now (DEC-0020).
  const over = lost ? item : (typed.over ?? item);
  const draft: ItemDraft = { ...(item ? itemDraft(item) : newItemDraft(newIn)), ...typed.fields };
  const problems: Problems = { ...refusal?.fields, ...found };
  const changed = over === null || isItemChanged(draft, over);
  const unit = draft.unit ? unitWord(draft.unit) : "units";

  const edit = (change: Partial<ItemDraft>) => {
    // What is being saved stays as it was sent.
    if (pending) return;
    setTyped({ fields: { ...typed.fields, ...change }, over });
    setFound(null);
    saving.clear();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending || !changed) return;
    const { details, problems: wrong } = readItem(draft);
    setFound(wrong ?? null);
    if (!details) return;
    setTyped({ ...typed, over });
    saving.send(
      over ? { id: over.id, body: itemChanges(details, over) } : { id: null, body: details },
    );
  };

  const text = (field: Exclude<keyof ItemDraft, "station" | "unit">) => ({
    id: `${id}-${field}`,
    autoComplete: "off",
    readOnly: pending,
    value: draft[field],
    onChange: (event: { target: { value: string } }) => edit({ [field]: event.target.value }),
    ...invalid(`${id}-${field}`, problems[field]),
  });

  const field = (name: keyof ItemDraft, label: string, input: ReactNode) => (
    <Field id={`${id}-${name}`} label={label} error={problems[name]} className="flex-1">
      {input}
    </Field>
  );

  const message = messageBeside(refusal, FIELDS);
  const meanwhile =
    lost && item && typed.over ? savedMeanwhileText(typed.fields, typed.over, item) : null;
  return (
    <form
      ref={form}
      aria-label={item ? "Edit the stock item" : "Add a stock item"}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      {field("name", "Name", <Input {...text("name")} maxLength={MAX_STOCK_NAME} />)}
      <Choice
        legend="Kept at"
        name={`${id}-station`}
        options={STATIONS}
        chosen={draft.station}
        onChoose={(value) => edit({ station: value })}
        error={problems["station"]}
      />
      {field(
        "category",
        "Category (optional)",
        <Input {...text("category")} maxLength={MAX_STOCK_CATEGORY} list={`${id}-categories`} />,
      )}
      <datalist id={`${id}-categories`}>
        {categories.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </datalist>
      <Choice
        legend="Measured in"
        name={`${id}-unit`}
        options={UNITS}
        chosen={draft.unit}
        onChoose={(value) => edit({ unit: value })}
        error={problems["unit"]}
      />
      <p className="-mt-2 text-sm text-muted-foreground">
        Where it is kept and its measure can&apos;t change once the item has stock or is in a
        recipe.
      </p>
      <div className="flex items-start gap-3">
        {field(
          "packLabel",
          "Pack (optional)",
          <Input {...text("packLabel")} maxLength={MAX_PACK_LABEL} placeholder="bottle" />,
        )}
        {field(
          "packSize",
          `Pack size (${unit})`,
          <Input {...text("packSize")} inputMode="numeric" />,
        )}
      </div>
      <div className="flex items-start gap-3">
        {field(
          "lowAt",
          `Low at (${unit})`,
          <Input {...text("lowAt")} inputMode="numeric" placeholder="0" />,
        )}
        {field(
          "lossPercent",
          "Line loss (%)",
          <Input {...text("lossPercent")} inputMode="decimal" placeholder="0" />,
        )}
      </div>
      <FormAlert>
        {lost && gone
          ? "Someone else archived this item meanwhile, so nothing was saved. Restore it from the archived items first."
          : lost && meanwhile
            ? `${message} ${meanwhile}`
            : message}
      </FormAlert>
      <div className="flex gap-2">
        <Button type="button" variant="outline" aria-disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          className={`flex-1 ${SETUP_BUTTON_CLASSES}`}
          disabled={!changed}
          aria-disabled={pending || !changed}
        >
          {pending ? "Saving…" : item ? "Save" : "Add item"}
        </Button>
      </div>
    </form>
  );
}
