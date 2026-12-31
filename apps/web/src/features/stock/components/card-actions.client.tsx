"use client";

import { Button } from "@waldo/ui/components/button";
import type { StockAction } from "../view-models/stock";

const LABELS: Record<StockAction, string> = {
  waste: "Log waste",
  receive: "Receive",
  count: "Count",
};

interface CardActionsProps {
  actions: readonly StockAction[];
  onAct: (action: StockAction, button: HTMLElement) => void;
}

/** What the person may do with a stock item, each opening its form. */
export function CardActions({ actions, onAct }: CardActionsProps) {
  if (actions.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-2 [&>:last-child:nth-child(odd)]:col-span-2">
      {actions.map((action) => (
        <Button
          key={action}
          type="button"
          variant="outline"
          onClick={(event) => onAct(action, event.currentTarget)}
        >
          {LABELS[action]}
        </Button>
      ))}
    </div>
  );
}
