"use client";

import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState, type ReactNode } from "react";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";
import type { MenuCategory } from "@waldo/api-client";
import {
  showsServeNames,
  type DetailsDraft,
  type Problems,
  type ServeDraft,
} from "../view-models/item-form";

interface DetailsFieldsProps {
  draft: DetailsDraft;
  /** In menu order. */
  categories: readonly MenuCategory[];
  problems: Problems;
  onChange: (change: Partial<DetailsDraft>) => void;
}

export function DetailsFields({ draft, categories, problems, onChange }: DetailsFieldsProps) {
  const id = useId();
  const text = (field: "name" | "description" | "tags", label: string, placeholder?: string) => (
    <Field id={`${id}-${field}`} label={label} error={problems[field]}>
      <Input
        id={`${id}-${field}`}
        autoComplete="off"
        placeholder={placeholder}
        maxLength={field === "name" ? 100 : 500}
        value={draft[field]}
        onChange={(event) => onChange({ [field]: event.target.value })}
        {...invalid(`${id}-${field}`, problems[field])}
      />
    </Field>
  );
  return (
    <>
      {text("name", "Name")}
      <Field id={`${id}-category`} label="Category" error={problems["categoryId"]}>
        <select
          id={`${id}-category`}
          className={SELECT_CLASSES}
          value={draft.categoryId}
          onChange={(event) => onChange({ categoryId: event.target.value })}
          {...invalid(`${id}-category`, problems["categoryId"])}
        >
          <option value="">Choose a category…</option>
          {categories.map((category) => {
            const parent = categories.find((other) => other.id === category.parentId);
            return (
              <option key={category.id} value={category.id}>
                {parent ? `${parent.name} › ${category.name}` : category.name}
              </option>
            );
          })}
        </select>
      </Field>
      <Field id={`${id}-station`} label="Prepared at" error={problems["station"]}>
        <select
          id={`${id}-station`}
          className={SELECT_CLASSES}
          value={draft.station}
          onChange={(event) => onChange({ station: event.target.value })}
          {...invalid(`${id}-station`, problems["station"])}
        >
          <option value="">Choose…</option>
          <option value="bar">Bar</option>
          <option value="kitchen">Kitchen</option>
        </select>
      </Field>
      {text("description", "Description (optional)")}
      {text("tags", "Tags (optional)", "Spicy, Vegan")}
    </>
  );
}

interface ServeFieldsProps {
  drafts: readonly ServeDraft[];
  problems: Problems;
  onChange: (drafts: ServeDraft[]) => void;
  /** What goes under a serve that is saved, given its id. */
  renderUnder?: ((serveId: string) => ReactNode) | undefined;
}

/** One price, or a name and a price for each serve. */
export function ServeFields({ drafts, problems, onChange, renderUnder }: ServeFieldsProps) {
  const id = useId();
  const [added, setAdded] = useState(0);
  const named = showsServeNames(drafts);
  const edit = (index: number, change: Partial<ServeDraft>) =>
    onChange(drafts.map((draft, at) => (at === index ? { ...draft, ...change } : draft)));
  const moveUp = (index: number) => {
    const next = [...drafts];
    next.splice(index - 1, 0, ...next.splice(index, 1));
    onChange(next);
  };

  return (
    <>
      {drafts.map((draft, index) => {
        const name = draft.name || `serve ${index + 1}`;
        const fieldId = `${id}-${draft.key}`;
        const nameError = problems[`serves.${index}.name`];
        const priceError = problems[`serves.${index}.price`];
        return (
          <fieldset key={draft.key} className="flex min-w-0 flex-col gap-1">
            <legend className="sr-only">{named ? `Serve ${index + 1}` : "Price"}</legend>
            <div className="flex items-start gap-2">
              {named && (
                <Field
                  id={`${fieldId}-name`}
                  label="Serve"
                  error={nameError}
                  className="flex-[3_1_0]"
                >
                  <Input
                    id={`${fieldId}-name`}
                    autoComplete="off"
                    maxLength={100}
                    value={draft.name}
                    onChange={(event) => edit(index, { name: event.target.value })}
                    {...invalid(`${fieldId}-name`, nameError)}
                  />
                </Field>
              )}
              <Field
                id={`${fieldId}-price`}
                label="Price (ETB)"
                error={priceError}
                className="flex-[2_1_0]"
              >
                <Input
                  id={`${fieldId}-price`}
                  inputMode="decimal"
                  autoComplete="off"
                  className="text-right tabular-nums"
                  value={draft.price}
                  onChange={(event) => edit(index, { price: event.target.value })}
                  {...invalid(`${fieldId}-price`, priceError)}
                />
              </Field>
            </div>
            {drafts.length > 1 && (
              <div className="flex gap-1">
                {index > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Move ${name} up`}
                    onClick={() => moveUp(index)}
                  >
                    Move up
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                  aria-label={`Remove ${name}`}
                  onClick={() => onChange(drafts.filter((_, at) => at !== index))}
                >
                  Remove
                </Button>
              </div>
            )}
            {draft.id !== undefined && renderUnder?.(draft.id)}
          </fieldset>
        );
      })}
      {problems["serves"] && (
        <p className="text-sm font-medium text-destructive">{problems["serves"]}</p>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => {
          setAdded(added + 1);
          onChange([...drafts, { key: `added-${added}`, name: "", price: "" }]);
        }}
      >
        Add another serve
      </Button>
    </>
  );
}
