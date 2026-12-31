"use client";

import type { StockItem } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { useState } from "react";
import { FormAlert, FormNote } from "@/shared/form-parts.client";
import type { useArchiveItem } from "../hooks/use-stock-writes";
import { isChangedElsewhere } from "../view-models/refusals";

interface ArchiveItemProps {
  /** The item as it is now. */
  item: StockItem;
  archiving: ReturnType<typeof useArchiveItem>;
  onAsk: () => void;
}

/**
 * "Archive", asked about once (EPIC-09/D12). A refusal names the serves that
 * use the item. It stands in a row of buttons, and takes a row once it asks.
 */
export function ArchiveItem({ item, archiving, onAsk }: ArchiveItemProps) {
  const { pending, refusal, error } = archiving;
  /** The version they were asked about. */
  const [asked, setAsked] = useState<number | null>(null);
  return (
    <>
      {asked === null ? (
        <Button
          type="button"
          variant="outline"
          className="border-destructive text-destructive"
          aria-disabled={pending}
          onClick={() => {
            if (pending) return;
            onAsk();
            setAsked(item.version);
          }}
        >
          Archive
        </Button>
      ) : (
        <div className="flex w-full flex-col gap-3">
          <FormNote>
            {item.name} leaves the stock list, and takes no deliveries, waste or counts. Its history
            and what is on hand are kept, and you can restore it.
          </FormNote>
          {/* Above the buttons: under them it would be out of sight on a phone. */}
          <FormAlert>{refusal?.message}</FormAlert>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              aria-disabled={pending}
              onClick={() => {
                if (pending) return;
                archiving.clear();
                setAsked(null);
              }}
            >
              Keep it
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="min-w-0 flex-1 whitespace-normal"
              aria-disabled={pending}
              onClick={() => {
                if (pending) return;
                // Once they were told that it changed, it is the item as it is now.
                const version = isChangedElsewhere(error) ? item.version : asked;
                setAsked(version);
                archiving.send({ id: item.id, version });
              }}
            >
              {pending ? "Archiving…" : "Archive this item"}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
