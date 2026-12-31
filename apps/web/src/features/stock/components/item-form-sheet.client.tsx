"use client";

import type { StockItem } from "@waldo/api-client";
import { Sheet } from "@waldo/ui/components/sheet";
import type { RefObject } from "react";
import { useArchiveItem, useSaveItem, type OnSaved } from "../hooks/use-stock-writes";
import { ArchiveItem } from "./archive-item.client";
import { ItemForm } from "./item-form.client";

interface ItemFormSheetProps {
  open: boolean;
  /** The item to edit as it is now; `null` adds one. */
  item: StockItem | null;
  gone: boolean;
  station: StockItem["station"];
  categories: readonly string[];
  finalFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
  onAdded: OnSaved;
  onSaved: OnSaved;
}

/** Admin's item form over the list, until the item sheet of task 8.3 holds it (EPIC-09/D22). */
export function ItemFormSheet(props: ItemFormSheetProps) {
  const { open, item, gone, station, categories, finalFocus, onClose, onAdded, onSaved } = props;
  const saving = useSaveItem(item ? onSaved : onAdded);
  const archiving = useArchiveItem(onSaved);
  const close = () => {
    // Whether it went through is about to be known.
    if (saving.pending || archiving.pending) return;
    saving.clear();
    archiving.clear();
    onClose();
  };
  return (
    <Sheet
      open={open}
      title={item ? `Edit ${item.name}` : "Add a stock item"}
      finalFocus={finalFocus}
      onClose={close}
    >
      <ItemForm
        key={item?.id ?? "new"}
        item={item}
        gone={gone}
        station={station}
        categories={categories}
        saving={saving}
        onCancel={close}
      />
      {item && <ArchiveItem item={item} archiving={archiving} busy={saving.pending} />}
    </Sheet>
  );
}
