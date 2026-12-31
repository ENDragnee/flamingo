"use client";

import type { MenuItem, ServeRecipe as Recipe, StockItem } from "@waldo/api-client";
import { MAX_RECIPE_COMPONENTS, STOCK_MESSAGES } from "@waldo/contracts";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState, type KeyboardEvent } from "react";
import {
  Field,
  invalid,
  Outcome,
  SELECT_CLASSES,
  SETUP_BUTTON_CLASSES,
} from "@/shared/panel-form.client";
import { useRecipe, useSaveRecipe, useStockChoices } from "../hooks/use-recipes";
import type { Problems } from "../view-models/item-form";
import {
  amountLabel,
  componentDrafts,
  emptyComponent,
  readRecipe,
  recipeChanged,
  servingsLeftText,
  stockChoices,
  withStockItem,
  type ComponentDraft,
} from "../view-models/recipe";
import type { ServeVersions } from "../view-models/serve-versions";

const NONE: Problems = {};
const NO_ITEMS: readonly StockItem[] = [];

interface ServeRecipeProps {
  item: MenuItem;
  serveId: string;
  /** The serve's name, or `null` for an item's only serve. */
  name: string | null;
  versions: ServeVersions;
}

/**
 * What one serve uses of the stock (FEATURE-0909, task 9.1; EPIC-09/D9), with
 * its own save. It stands inside the price form, so it is no form itself.
 */
export function ServeRecipe({ item, serveId, name, versions }: ServeRecipeProps) {
  /** What was typed, and the recipe it started from. Until then the rows follow the saved one. */
  const [edit, setEdit] = useState<{ rows: ComponentDraft[]; loaded: Recipe } | null>(null);
  const [found, setFound] = useState(NONE);
  const [added, setAdded] = useState(0);
  const { recipe, failed } = useRecipe(item.id, serveId);
  const stock = useStockChoices(item.station);
  const saving = useSaveRecipe(item.id, serveId, versions, () => setEdit(null));

  const loaded = edit?.loaded ?? recipe;
  if (!loaded) {
    return failed ? (
      <p role="alert" className="text-sm font-medium text-destructive">
        Couldn&apos;t load the recipe. Reload the page to try again.
      </p>
    ) : null;
  }

  const rows = edit?.rows ?? componentDrafts(loaded.components);
  const changed = recipeChanged(rows, (recipe ?? loaded).components);
  const problems = { ...saving.refusal?.fields, ...found };
  const left = servingsLeftText((recipe ?? loaded).left);
  const station = item.station === "bar" ? "bar" : "kitchen";

  const change = (next: ComponentDraft[]) => {
    setEdit({ rows: next, loaded });
    setFound(NONE);
    saving.clear();
  };
  const save = () => {
    if (saving.pending || !changed) return;
    const read = readRecipe(rows);
    setFound("problems" in read ? read.problems : NONE);
    if ("components" in read) {
      saving.save({ version: loaded.version, components: read.components });
    }
  };
  /** Enter in a field saves the recipe, not the price form around it. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    save();
  };

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the keys come from the fields inside
    <fieldset
      aria-label={name ? `Recipe for ${name}` : "Recipe"}
      onKeyDown={onKeyDown}
      className="flex min-w-0 flex-col gap-3 rounded-md bg-secondary p-3"
    >
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-semibold">Recipe</span>
        {left && <span className="text-sm text-muted-foreground">{left}</span>}
      </p>
      {rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No stock items here, so the stock this serve uses is not tracked.
        </p>
      )}
      {rows.map((row, index) => (
        <ComponentFields
          key={row.key}
          row={row}
          items={stock.items ?? NO_ITEMS}
          itemError={problems[`components.${index}.stockItemId`]}
          amountError={problems[`components.${index}.quantity`]}
          onChange={(next) => change(rows.map((other, at) => (at === index ? next : other)))}
          onRemove={() => change(rows.filter((_, at) => at !== index))}
        />
      ))}
      {problems["components"] && (
        <p className="text-sm font-medium text-destructive">{problems["components"]}</p>
      )}
      {stock.error && (
        <p className="text-sm text-muted-foreground">
          {stock.notAllowed
            ? `You can't see the ${station}'s stock, so you can't add stock items here.`
            : "Couldn't load the stock items. Reload the page to add one."}
        </p>
      )}
      {stock.items?.length === 0 && (
        <p className="text-sm text-muted-foreground">The {station} has no stock items yet.</p>
      )}
      {rows.length >= MAX_RECIPE_COMPONENTS ? (
        <p className="text-sm text-muted-foreground">{STOCK_MESSAGES.tooManyComponents}.</p>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          disabled={!stock.items?.length}
          onClick={() => {
            setAdded(added + 1);
            change([...rows, emptyComponent(`added-${added}`)]);
          }}
        >
          Add stock item
        </Button>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="sm"
          disabled={saving.pending || !changed}
          className={SETUP_BUTTON_CLASSES}
          onClick={save}
        >
          {saving.pending ? "Saving…" : "Save recipe"}
        </Button>
        <Outcome
          done={saving.done && !changed ? "Recipe saved" : null}
          refusal={saving.refusal?.message ?? null}
        />
      </div>
    </fieldset>
  );
}

interface ComponentFieldsProps {
  row: ComponentDraft;
  items: readonly StockItem[];
  itemError: string | undefined;
  amountError: string | undefined;
  onChange: (row: ComponentDraft) => void;
  onRemove: () => void;
}

function ComponentFields(props: ComponentFieldsProps) {
  const { row, items, itemError, amountError, onChange, onRemove } = props;
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-2">
        <Field id={`${id}-item`} label="Stock item" error={itemError} className="flex-[3_1_0]">
          <select
            id={`${id}-item`}
            className={SELECT_CLASSES}
            value={row.stockItemId}
            onChange={(event) =>
              onChange(
                withStockItem(
                  row,
                  items.find((item) => item.id === event.target.value),
                ),
              )
            }
            {...invalid(`${id}-item`, itemError)}
          >
            <option value="" disabled>
              Choose…
            </option>
            {stockChoices(row, items).map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id={`${id}-amount`}
          label={amountLabel(row.unit)}
          error={amountError}
          className="flex-[2_1_0]"
        >
          <Input
            id={`${id}-amount`}
            inputMode="numeric"
            autoComplete="off"
            className="bg-card text-right tabular-nums"
            value={row.quantity}
            onChange={(event) => onChange({ ...row, quantity: event.target.value })}
            {...invalid(`${id}-amount`, amountError)}
          />
        </Field>
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-destructive"
          aria-label={`Remove ${row.name || "this stock item"}`}
          onClick={onRemove}
        >
          Remove
        </Button>
        {row.archived && <Badge tone="trouble">Archived</Badge>}
      </div>
    </div>
  );
}
