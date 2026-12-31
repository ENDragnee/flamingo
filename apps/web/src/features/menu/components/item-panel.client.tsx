"use client";

import { Button } from "@waldo/ui/components/button";
import { useState, type FormEvent, type ReactNode } from "react";
import { Outcome, Panel, SETUP_BUTTON_CLASSES } from "@/shared/panel-form.client";
import type { MenuCategory, MenuItem } from "@waldo/api-client";
import { useAddItem, useItemActions } from "../hooks/use-menu-item";
import {
  detailsDraft,
  EMPTY_DETAILS,
  EMPTY_SERVE,
  readDetails,
  readServes,
  serveDrafts,
  servesChanged,
  type DetailsDraft,
  type Problems,
  type ServeDraft,
} from "../view-models/item-form";
import { servePrices } from "../view-models/menu-admin";
import { createServeVersions, type ServeVersions } from "../view-models/serve-versions";
import { DetailsFields, ServeFields } from "./fields.client";
import { ServeRecipe } from "./serve-recipe.client";

const NONE: Problems = {};

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 border-t pt-4">
      <legend className="float-left mb-1 font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

interface AddItemPanelProps {
  categories: readonly MenuCategory[];
  /** The category the list is showing, already chosen in the form. */
  categoryId: string | null;
  onClose: () => void;
}

/** Adds items one after another: the category and station stay for the next one. */
export function AddItemPanel({ categories, categoryId, onClose }: AddItemPanelProps) {
  const { add, clear, pending, added, refusal } = useAddItem();
  const [details, setDetails] = useState({ ...EMPTY_DETAILS, categoryId: categoryId ?? "" });
  const [serves, setServes] = useState([EMPTY_SERVE]);
  const [found, setFound] = useState(NONE);
  const problems = { ...refusal?.fields, ...found };

  const edited = () => {
    setFound(NONE);
    clear();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const read = { ...readDetails(details) };
    const readServe = readServes(serves);
    setFound({ ...read.problems, ...("problems" in readServe ? readServe.problems : {}) });
    if (!read.details || "problems" in readServe) return;
    const { description, ...rest } = read.details;
    add(
      { body: { ...rest, ...(description ? { description } : {}), serves: readServe.serves } },
      {
        onSuccess: () => {
          setDetails((sent) => ({
            ...EMPTY_DETAILS,
            categoryId: sent.categoryId,
            station: sent.station,
          }));
          setServes([EMPTY_SERVE]);
        },
      },
    );
  };

  return (
    <Panel title="Add an item" label="Add an item" onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <DetailsFields
          draft={details}
          categories={categories}
          problems={problems}
          onChange={(change) => {
            setDetails((current) => ({ ...current, ...change }));
            edited();
          }}
        />
        <ServeFields
          drafts={serves}
          problems={problems}
          onChange={(next) => {
            setServes(next);
            edited();
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending} className={SETUP_BUTTON_CLASSES}>
            {pending ? "Adding…" : "Add item"}
          </Button>
          <Outcome
            done={added ? `Added ${added.name}.` : null}
            refusal={refusal?.message ?? null}
          />
        </div>
      </form>
    </Panel>
  );
}

interface EditItemPanelProps {
  item: MenuItem;
  categories: readonly MenuCategory[];
  /** Whether each serve shows its recipe (EPIC-09/D22). */
  managesRecipes?: boolean;
  onClose: () => void;
}

/** Everything admin can do to one item, each part with its own save and its own refusal. */
export function EditItemPanel({
  item,
  categories,
  managesRecipes = false,
  onClose,
}: EditItemPanelProps) {
  const [versions] = useState(createServeVersions);
  const actions = useItemActions(item, versions);
  return (
    <Panel title={item.name} label={`Edit ${item.name}`} onClose={onClose}>
      <ServesForm
        item={item}
        actions={actions.serves}
        recipeVersions={managesRecipes ? versions : null}
      />
      <DetailsForm item={item} categories={categories} actions={actions.details} />
      <Listing item={item} actions={actions.listing} onDeleted={onClose} />
    </Panel>
  );
}

type Actions = ReturnType<typeof useItemActions>;

interface ServesFormProps {
  item: MenuItem;
  actions: Actions["serves"];
  /** For the recipes under the serves; `null` shows none. */
  recipeVersions: ServeVersions | null;
}

function ServesForm({ item, actions, recipeVersions }: ServesFormProps) {
  /** What was typed, and the item it started from. Until then the form follows the saved item. */
  const [edit, setEdit] = useState<{ drafts: ServeDraft[]; loaded: MenuItem } | null>(null);
  const loaded = edit?.loaded ?? item;
  const drafts = edit?.drafts ?? serveDrafts(item);
  const [found, setFound] = useState(NONE);
  const changed = servesChanged(drafts, item);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const read = readServes(drafts, loaded);
    setFound("problems" in read ? read.problems : NONE);
    if ("serves" in read) actions.save(loaded, read.serves, () => setEdit(null));
  };

  return (
    <form noValidate onSubmit={submit}>
      <Part title="Price">
        <ServeFields
          drafts={drafts}
          problems={{ ...actions.refusal?.fields, ...found }}
          onChange={(next) => {
            setEdit({ drafts: next, loaded });
            setFound(NONE);
            actions.clear();
          }}
          renderUnder={
            recipeVersions
              ? (serveId) => (
                  <ServeRecipe
                    item={item}
                    serveId={serveId}
                    name={servePrices(item).find(({ id }) => id === serveId)?.name ?? null}
                    versions={recipeVersions}
                  />
                )
              : undefined
          }
        />
        <p className="text-sm text-muted-foreground">
          A new price applies to orders sent from now on. Orders already sent keep the old one.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            disabled={actions.pending || !changed}
            className={SETUP_BUTTON_CLASSES}
          >
            {actions.pending ? "Saving…" : "Save price"}
          </Button>
          <Outcome
            done={actions.done && !changed ? "Saved" : null}
            refusal={actions.refusal?.message ?? null}
          />
        </div>
      </Part>
    </form>
  );
}

interface DetailsFormProps {
  item: MenuItem;
  categories: readonly MenuCategory[];
  actions: Actions["details"];
}

function DetailsForm({ item, categories, actions }: DetailsFormProps) {
  /** What was typed, and the version it started from. Until then the form follows the saved item. */
  const [edit, setEdit] = useState<{ draft: DetailsDraft; version: number } | null>(null);
  const draft = edit?.draft ?? detailsDraft(item);
  const version = edit?.version ?? item.version;
  const [found, setFound] = useState(NONE);
  const saved = readDetails(detailsDraft(item));
  const read = readDetails(draft);
  const changed = JSON.stringify(read) !== JSON.stringify(saved);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setFound(read.problems ?? NONE);
    if (read.details) actions.save({ ...read.details, version }, () => setEdit(null));
  };

  return (
    <form noValidate onSubmit={submit}>
      <Part title="Details">
        <DetailsFields
          draft={draft}
          categories={categories}
          problems={{ ...actions.refusal?.fields, ...found }}
          onChange={(change) => {
            setEdit({ draft: { ...draft, ...change }, version });
            setFound(NONE);
            actions.clear();
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            disabled={actions.pending || !changed}
            className={SETUP_BUTTON_CLASSES}
          >
            {actions.pending ? "Saving…" : "Save details"}
          </Button>
          <Outcome
            done={actions.done && !changed ? "Saved" : null}
            refusal={actions.refusal?.message ?? null}
          />
        </div>
      </Part>
    </form>
  );
}

interface ListingProps {
  item: MenuItem;
  actions: Actions["listing"];
  onDeleted: () => void;
}

/** Sold out, hidden and deleted: three different things (EPIC-02/D4). */
function Listing({ item, actions, onDeleted }: ListingProps) {
  const [confirming, setConfirming] = useState(false);
  const hidden = item.hiddenAt !== null;
  const outOfStock = item.soldOutReason === "out_of_stock";
  const soldOut = item.soldOutReason === "manual";

  return (
    <Part title="On the menu">
      <p className="text-sm text-muted-foreground">
        {outOfStock
          ? "Stock ran out. It can be ordered again when stock is added."
          : "Sold out stays on the menu but can't be ordered. Hidden is on no menu at all."}
      </p>
      <div className="flex flex-wrap gap-2">
        {!outOfStock && (
          <Button
            type="button"
            variant="outline"
            disabled={actions.pending}
            onClick={() => actions.setSoldOut(!soldOut)}
          >
            {soldOut ? "Mark available" : "Mark sold out"}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={actions.pending}
          onClick={() => {
            setConfirming(false);
            actions.setHidden(!hidden);
          }}
        >
          {hidden ? "Show on menu" : "Hide from menu"}
        </Button>
        {!confirming && !actions.onlyHide && (
          <Button
            type="button"
            variant="outline"
            className="border-destructive text-destructive"
            onClick={() => {
              actions.clear();
              setConfirming(true);
            }}
          >
            Delete
          </Button>
        )}
      </div>
      {confirming && !actions.onlyHide && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={actions.pending}
            className="bg-destructive text-on-tone hover:bg-destructive hover:brightness-110"
            onClick={() => actions.remove(onDeleted)}
          >
            Delete {item.name} for good
          </Button>
          <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </div>
      )}
      <Outcome done={null} refusal={actions.refusal?.message ?? null} />
    </Part>
  );
}
