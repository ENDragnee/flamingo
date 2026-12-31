"use client";

import type { Station, StockItemList } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Sheet } from "@waldo/ui/components/sheet";
import { useEffect, useRef, useState, type RefObject } from "react";
import { FormAlert } from "@/shared/form-parts.client";
import type { VenueClock } from "@/shared/venue-clock";
import { useStockItem } from "../hooks/use-stock-item";
import {
  useArchiveItem,
  useRestoreItem,
  useSaveItem,
  type OnSaved,
} from "../hooks/use-stock-writes";
import { itemRefusalOf, mayTryAgain, placeText } from "../view-models/history";
import { isRefused } from "../view-models/stock";
import { ArchiveItem } from "./archive-item.client";
import { ItemFacts } from "./item-facts";
import { ItemForm } from "./item-form.client";
import { ItemHistory } from "./item-history.client";

interface ItemSheetProps {
  itemId: string;
  /** The day that used and waste are of, or `null` while the list is not there. */
  day: StockItemList["day"];
  clock: VenueClock;
  /** They may edit, archive and restore items. */
  manages: boolean;
  /** The stations whose stock the person sees. */
  stations: readonly Station[];
  /** They were refused the whole list. */
  listRefused: boolean;
  categories: readonly string[];
  /** Finds what gets the focus once it is closed. */
  finalFocus: () => HTMLElement | null;
  onClose: () => void;
  onSaved: OnSaved;
}

/**
 * One stock item over the list, at an address of its own (FEATURE-0908, task
 * 8.3; EPIC-09/D22): its facts and its history, with "Edit", "Archive" and
 * "Restore" for admin. The form takes the facts' place, so there is never a
 * sheet over a sheet. Give it the item's id as its `key`.
 */
export function ItemSheet(props: ItemSheetProps) {
  const { itemId, day, clock, manages, categories, finalFocus, onClose, onSaved } = props;
  const { item, error, retry } = useStockItem(itemId);
  const [editing, setEditing] = useState(false);
  /** What became of the last thing done here. */
  const [done, setDone] = useState<string | null>(null);

  const form = useRef<HTMLDivElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const said = useRef<HTMLOutputElement>(null);
  /** What takes the focus once it is drawn, as the button that had it goes. */
  const focusNext = useRef<RefObject<HTMLElement | null> | null>(null);

  const saved: OnSaved = (now, what) => {
    focusNext.current = said;
    setEditing(false);
    setDone(what);
    onSaved(now, what);
  };
  const saving = useSaveItem(saved);
  const archiving = useArchiveItem(saved);
  const restoring = useRestoreItem(saved);
  // Once it is done, only the stock is still being read again.
  const sending = !done && (saving.pending || archiving.pending || restoring.pending);

  useEffect(() => {
    const target = focusNext.current?.current;
    if (!target) return;
    focusNext.current = null;
    target.focus();
  });

  const close = () => {
    // Whether it went through is about to be known.
    if (!sending) onClose();
  };
  const startEditing = () => {
    if (sending) return;
    setDone(null);
    archiving.clear();
    focusNext.current = form;
    setEditing(true);
  };
  const stopEditing = () => {
    if (sending) return;
    saving.clear();
    focusNext.current = edit;
    setEditing(false);
  };

  // What was typed stays when the item is refused meanwhile, but no amount does.
  const shown = editing || !isRefused(error) ? item : undefined;
  const archived = shown?.archivedAt != null;
  return (
    <Sheet
      open
      title={shown ? (editing ? `Edit ${shown.name}` : shown.name) : "Stock item"}
      description={shown && !editing && placeText(shown)}
      finalFocus={finalFocus}
      onClose={close}
      className="min-[640px]:w-[36rem]"
    >
      {!shown ? (
        error ? (
          <div className="flex flex-col items-start gap-3">
            <p role="alert" className="font-medium text-destructive">
              {itemRefusalOf(error, props)}
            </p>
            {mayTryAgain(error) && (
              <Button type="button" variant="outline" onClick={retry}>
                Try again
              </Button>
            )}
          </div>
        ) : (
          <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />
        )
      ) : editing ? (
        <div ref={form} tabIndex={-1} className="outline-none">
          <ItemForm
            item={shown}
            station={shown.station}
            categories={categories}
            saving={saving}
            onCancel={stopEditing}
          />
        </div>
      ) : (
        <>
          <output
            ref={said}
            tabIndex={-1}
            className="font-semibold text-ready outline-none empty:hidden"
          >
            {done}
          </output>
          {archived && (
            <p className="rounded-md bg-muted px-3.5 py-3 font-semibold">
              This item is archived, so it is not on the stock list and takes no deliveries, waste
              or counts. Its history is kept.
              {!manages && " Admin can restore it."}
            </p>
          )}
          <ItemFacts item={shown} day={archived ? null : day} clock={clock} />
          {manages && (
            <div className="flex flex-col gap-3">
              {archived ? (
                <>
                  <FormAlert>{(restoring.refusal ?? archiving.refusal)?.message}</FormAlert>
                  <Button
                    type="button"
                    variant="outline"
                    className="self-start"
                    aria-disabled={restoring.pending}
                    onClick={() => {
                      setDone(null);
                      restoring.send({ id: shown.id, version: shown.version });
                    }}
                  >
                    {restoring.pending ? "Restoring…" : "Restore"}
                  </Button>
                </>
              ) : (
                <>
                  <FormAlert>{restoring.refusal?.message}</FormAlert>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      ref={edit}
                      type="button"
                      variant="outline"
                      aria-disabled={sending}
                      onClick={startEditing}
                    >
                      Edit
                    </Button>
                    <ArchiveItem item={shown} archiving={archiving} onAsk={() => setDone(null)} />
                  </div>
                </>
              )}
            </div>
          )}
          <ItemHistory itemId={itemId} unit={shown.unit} clock={clock} />
        </>
      )}
    </Sheet>
  );
}
