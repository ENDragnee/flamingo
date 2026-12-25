"use client";

import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import { useState } from "react";
import { SETUP_BUTTON_CLASSES } from "@/shared/panel-form.client";
import type { MenuCategory, MenuItem } from "@/shared/pending-api/menu";
import { useMenuAdmin } from "../hooks/use-menu-admin";
import {
  itemStatus,
  menuSections,
  orderCategories,
  servePrices,
  type MenuSection,
} from "../view-models/menu-admin";
import { CategoryPanel } from "./category-panel.client";
import { AddItemPanel, EditItemPanel } from "./item-panel.client";

/**
 * Admin's menu screen (FEATURE-0208, task 8.1): every item under its
 * category, found by search or by category, with the form that adds or edits
 * one, or the category tools, beside the list.
 */
export function MenuAdmin() {
  const { menu, error } = useMenuAdmin();
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  /** What is open beside the list: an item by id, `new` or `categories`. */
  const [open, setOpen] = useState<string | null>(null);

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the menu. Reload the page to try again.
      </p>
    );
  }
  if (!menu) {
    return <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />;
  }

  const sections = menuSections(menu.categories, menu.items, { search, categoryId });
  const categories = orderCategories(menu.categories);
  const editing = menu.items.find(({ id }) => id === open);
  const close = () => setOpen(null);
  const count = sections.reduce((total, section) => total + section.items.length, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Input
          type="search"
          aria-label="Search the menu"
          placeholder="Search the menu"
          autoComplete="off"
          className="w-full min-[640px]:w-80"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <output className="text-sm text-muted-foreground">
          {count === 1 ? "1 item" : `${count} items`}
        </output>
        <div className="flex gap-2 min-[640px]:ml-auto">
          <Button type="button" variant="outline" onClick={() => setOpen("categories")}>
            Categories
          </Button>
          <Button type="button" className={SETUP_BUTTON_CLASSES} onClick={() => setOpen("new")}>
            Add item
          </Button>
        </div>
      </div>
      <CategoryChips categories={categories} selectedId={categoryId} onSelect={setCategoryId} />
      <div
        className={cn(
          "grid items-start gap-4",
          (editing || open === "new" || open === "categories") &&
            "min-[1100px]:grid-cols-[minmax(0,1fr)_23rem]",
        )}
      >
        {sections.length > 0 ? (
          <MenuTable sections={sections} openId={open} onEdit={setOpen} />
        ) : (
          <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
            {menu.items.length > 0 ? "Nothing matches that search." : "The menu is empty."}
          </p>
        )}
        {open === "new" && (
          <AddItemPanel categories={categories} categoryId={categoryId} onClose={close} />
        )}
        {open === "categories" && (
          <CategoryPanel categories={menu.categories} items={menu.items} onClose={close} />
        )}
        {editing && (
          <EditItemPanel key={editing.id} item={editing} categories={categories} onClose={close} />
        )}
      </div>
    </div>
  );
}

interface CategoryChipsProps {
  categories: readonly MenuCategory[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

function CategoryChips({ categories, selectedId, onSelect }: CategoryChipsProps) {
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="sr-only">Category</legend>
      {[{ id: null, name: "All" }, ...categories].map(({ id, name }) => (
        <button
          key={id ?? "all"}
          type="button"
          aria-pressed={id === selectedId}
          onClick={() => onSelect(id)}
          className={cn(
            "min-h-10 rounded-md border px-3.5 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring",
            id === selectedId
              ? "border-role-stock bg-role-stock text-on-tone"
              : "bg-card text-muted-foreground hover:text-foreground",
          )}
        >
          {name}
        </button>
      ))}
    </fieldset>
  );
}

interface MenuTableProps {
  sections: readonly MenuSection[];
  openId: string | null;
  onEdit: (id: string) => void;
}

/** Its columns follow the table's own width, which the open form narrows. */
function MenuTable({ sections, openId, onEdit }: MenuTableProps) {
  return (
    <div className="@container overflow-x-auto rounded-lg border bg-card">
      <table aria-label="Menu" className="w-full border-collapse text-[0.95rem]">
        <thead>
          <tr className="border-b text-left text-sm text-muted-foreground">
            <th scope="col" className="px-4 py-3 font-semibold">
              Item
            </th>
            <th scope="col" className="hidden px-4 py-3 font-semibold @min-[600px]:table-cell">
              Prepared at
            </th>
            <th scope="col" className="px-2 py-3 text-right font-semibold @min-[600px]:px-4">
              Price
            </th>
            <th scope="col" className="hidden px-4 py-3 font-semibold @min-[600px]:table-cell">
              Status
            </th>
            <th scope="col" className="py-3 pr-3">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        {sections.map((section) => (
          <tbody key={section.id} className="border-b last:border-b-0">
            <tr className="bg-secondary">
              <th scope="rowgroup" colSpan={5} className="px-4 py-2 text-left font-bold">
                {section.parentName && (
                  <span className="font-semibold text-muted-foreground">
                    {section.parentName} ›{" "}
                  </span>
                )}
                {section.name}
              </th>
            </tr>
            {section.items.map((item) => (
              <ItemRow key={item.id} item={item} open={item.id === openId} onEdit={onEdit} />
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

interface ItemRowProps {
  item: MenuItem;
  open: boolean;
  onEdit: (id: string) => void;
}

function ItemRow({ item, open, onEdit }: ItemRowProps) {
  const status = itemStatus(item);
  return (
    <tr className={cn("border-t", open && "bg-role-stock-soft")}>
      <th scope="row" className="px-4 py-2.5 text-left font-normal">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <b>{item.name}</b>
          {item.tags.map((tag) => (
            <Badge key={tag} className="text-xs">
              {tag}
            </Badge>
          ))}
        </span>
        {item.description && (
          <span className="block text-sm text-muted-foreground">{item.description}</span>
        )}
        {/* A narrow table has no room for the status column. */}
        <Badge tone={status.tone} className="mt-1.5 @min-[600px]:hidden">
          {status.label}
        </Badge>
      </th>
      <td className="hidden px-4 py-2.5 @min-[600px]:table-cell">
        {item.station === "bar" ? "Bar" : "Kitchen"}
      </td>
      <td className="px-2 py-2.5 text-right @min-[600px]:px-4">
        {servePrices(item).map(({ id, name, price }) => (
          <span key={id} className="block whitespace-nowrap">
            {name && <span className="mr-2 text-sm text-muted-foreground">{name}</span>}
            <Money amount={santim(price)} />
          </span>
        ))}
      </td>
      <td className="hidden px-4 py-2.5 @min-[600px]:table-cell">
        <Badge tone={status.tone}>{status.label}</Badge>
      </td>
      <td className="py-2.5 pr-3 text-right">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Edit ${item.name}`}
          aria-pressed={open}
          onClick={() => onEdit(item.id)}
        >
          Edit
        </Button>
      </td>
    </tr>
  );
}
