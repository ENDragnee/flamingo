"use client";

import type { StockItem } from "@waldo/api-client";
import { Sheet } from "@waldo/ui/components/sheet";
import { useSaveItem, type OnSaved } from "../hooks/use-stock-writes";
import { ItemForm } from "./item-form.client";

interface AddItemSheetProps {
  open: boolean;
  /** Where the item starts. */
  station: StockItem["station"];
  categories: readonly string[];
  /** Finds what gets the focus once it is closed. */
  finalFocus: () => HTMLElement | null;
  onClose: () => void;
  onAdded: OnSaved;
}

/** Admin's form for a new stock item, over the list (EPIC-09/D12, D22). */
export function AddItemSheet(props: AddItemSheetProps) {
  const { open, station, categories, finalFocus, onClose, onAdded } = props;
  const saving = useSaveItem(onAdded);
  const close = () => {
    // Whether it went through is about to be known.
    if (saving.pending) return;
    saving.clear();
    onClose();
  };
  return (
    <Sheet open={open} title="Add a stock item" finalFocus={finalFocus} onClose={close}>
      <ItemForm
        item={null}
        station={station}
        categories={categories}
        saving={saving}
        onCancel={close}
      />
    </Sheet>
  );
}
