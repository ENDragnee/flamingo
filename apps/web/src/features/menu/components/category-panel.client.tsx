"use client";

import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { cn } from "@waldo/ui/lib/utils";
import { useId, useState, type FormEvent } from "react";
import type { MenuCategory, MenuItem } from "@/shared/pending-api/menu";
import { useAddCategory, useEditCategory, useReorderCategories } from "../hooks/use-categories";
import { moveTo, possibleParents, withOrder } from "../view-models/categories";
import { siblings } from "../view-models/menu-admin";
import { Field, invalid, MENU_BUTTON_CLASSES, Outcome, SELECT_CLASSES } from "./fields.client";
import { Panel } from "./panel.client";

interface CategoryPanelProps {
  categories: readonly MenuCategory[];
  items: readonly MenuItem[];
  onClose: () => void;
}

/**
 * The category tools (menu-catalog spec, "Categories"): add, rename, place
 * inside a top-level category, and reorder by dragging a row or with its
 * arrows, which also work by keyboard and touch.
 */
export function CategoryPanel({ categories, items, onClose }: CategoryPanelProps) {
  const { reorder, saving, refusal } = useReorderCategories();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragged, setDragged] = useState<MenuCategory | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  const shown = withOrder(categories, saving);

  const move = (category: MenuCategory, targetId: string) => {
    const ids = siblings(shown, category.parentId).map(({ id }) => id);
    const next = moveTo(ids, category.id, targetId);
    if (next.join() === ids.join()) return;
    reorder({ parentId: category.parentId, ids: next });
    setMoved(`${category.name} is now ${next.indexOf(category.id) + 1} of ${next.length}`);
  };
  const endDrag = () => {
    setDragged(null);
    setOverId(null);
  };

  const list = (parentId: string | null) => {
    const group = siblings(shown, parentId);
    if (group.length === 0) return null;
    return (
      <ul className={cn("flex flex-col gap-1.5", parentId && "mt-1.5 ml-6")}>
        {group.map((category, index) => {
          const { id, name } = category;
          const above = group[index - 1];
          const below = group[index + 1];
          const count = items.filter((item) => item.categoryId === id).length;
          // Only a category with the same parent can take its place.
          const target = dragged !== null && dragged.id !== id && dragged.parentId === parentId;
          return (
            <li key={id}>
              {editingId === id ? (
                <EditCategoryForm
                  category={category}
                  categories={categories}
                  onDone={() => setEditingId(null)}
                />
              ) : (
                // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- the arrows do the same without a mouse
                <div
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    // Firefox starts no drag without data.
                    event.dataTransfer.setData("text/plain", name);
                    setDragged(category);
                  }}
                  onDragEnd={endDrag}
                  onDragOver={(event) => {
                    if (!target) return;
                    event.preventDefault();
                    setOverId(id);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (target) move(dragged, id);
                    endDrag();
                  }}
                  className={cn(
                    "flex cursor-grab items-center gap-1 rounded-md border bg-card py-1 pr-1 pl-2",
                    dragged?.id === id && "opacity-45",
                    target && overId === id && "border-role-stock bg-role-stock-soft",
                  )}
                >
                  <span aria-hidden="true" className="text-muted-foreground select-none">
                    ⠿
                  </span>
                  <span className="min-w-0 flex-1 px-1 break-words">
                    <b className="font-semibold">{name}</b>{" "}
                    <span className="text-sm text-muted-foreground">{count}</span>
                    <span className="sr-only">{count === 1 ? " item" : " items"}</span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Move ${name} up`}
                    disabled={!above}
                    onClick={() => above && move(category, above.id)}
                  >
                    ↑
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Move ${name} down`}
                    disabled={!below}
                    onClick={() => below && move(category, below.id)}
                  >
                    ↓
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Edit ${name}`}
                    onClick={() => setEditingId(id)}
                  >
                    Edit
                  </Button>
                </div>
              )}
              {parentId === null && list(id)}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <Panel title="Categories" label="Categories" onClose={onClose}>
      <AddCategoryForm categories={categories} />
      <div className="flex flex-col gap-3 border-t pt-4">
        <p className="text-sm text-muted-foreground">
          Every menu lists its items in this order. Drag a row to move it, or use its arrows.
        </p>
        {list(null)}
        <Outcome done={refusal ? null : moved} refusal={refusal?.message ?? null} />
      </div>
    </Panel>
  );
}

interface CategoryFieldsProps {
  name: string;
  parentId: string | null;
  parents: readonly MenuCategory[];
  /** Why there is nothing to go inside, when that needs saying. */
  noParents?: string;
  errors: Readonly<Record<string, string>>;
  onChange: (change: { name?: string; parentId?: string | null }) => void;
}

function CategoryFields({
  name,
  parentId,
  parents,
  noParents,
  errors,
  onChange,
}: CategoryFieldsProps) {
  const id = useId();
  return (
    <>
      <Field id={`${id}-name`} label="Category name" error={errors["name"]}>
        <Input
          id={`${id}-name`}
          autoComplete="off"
          value={name}
          onChange={(event) => onChange({ name: event.target.value })}
          {...invalid(`${id}-name`, errors["name"])}
        />
      </Field>
      {parents.length > 0 ? (
        <Field id={`${id}-parent`} label="Inside" error={errors["parentId"]}>
          <select
            id={`${id}-parent`}
            className={SELECT_CLASSES}
            value={parentId ?? ""}
            onChange={(event) => onChange({ parentId: event.target.value || null })}
            {...invalid(`${id}-parent`, errors["parentId"])}
          >
            <option value="">Nothing (top level)</option>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.id}>
                {parent.name}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        noParents && <p className="text-sm text-muted-foreground">{noParents}</p>
      )}
    </>
  );
}

const NEW = { name: "", parentId: null as string | null };
const NO_NAME = { name: "Enter a name" };

function AddCategoryForm({ categories }: { categories: readonly MenuCategory[] }) {
  const { add, clear, pending, added, refusal } = useAddCategory();
  const [draft, setDraft] = useState(NEW);
  const [unnamed, setUnnamed] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = draft.name.trim();
    setUnnamed(!name);
    if (name) add({ ...draft, name }, () => setDraft(NEW));
  };

  return (
    <form noValidate onSubmit={submit} aria-label="Add a category" className="flex flex-col gap-3">
      <CategoryFields
        {...draft}
        parents={possibleParents(categories)}
        errors={unnamed ? NO_NAME : (refusal?.fields ?? {})}
        onChange={(change) => {
          setDraft((current) => ({ ...current, ...change }));
          setUnnamed(false);
          clear();
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} className={MENU_BUTTON_CLASSES}>
          {pending ? "Adding…" : "Add category"}
        </Button>
        <Outcome done={added ? `Added ${added.name}.` : null} refusal={refusal?.message ?? null} />
      </div>
    </form>
  );
}

interface EditCategoryFormProps {
  category: MenuCategory;
  categories: readonly MenuCategory[];
  onDone: () => void;
}

function EditCategoryForm({ category, categories, onDone }: EditCategoryFormProps) {
  const { save, clear, pending, refusal } = useEditCategory(category);
  const [draft, setDraft] = useState({ name: category.name, parentId: category.parentId });
  const [unnamed, setUnnamed] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = draft.name.trim();
    setUnnamed(!name);
    if (name) save({ ...draft, name }, onDone);
  };

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label={`Edit ${category.name}`}
      className="flex flex-col gap-3 rounded-md border border-role-stock p-3"
    >
      <CategoryFields
        {...draft}
        parents={possibleParents(categories, category.id)}
        {...(siblings(categories, category.id).length > 0 && {
          noParents: "It has categories inside it, so it stays at the top level.",
        })}
        errors={unnamed ? NO_NAME : (refusal?.fields ?? {})}
        onChange={(change) => {
          setDraft((current) => ({ ...current, ...change }));
          setUnnamed(false);
          clear();
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending} className={MENU_BUTTON_CLASSES}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Outcome done={null} refusal={refusal?.message ?? null} />
      </div>
    </form>
  );
}
