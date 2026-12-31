"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useRef, type ComponentProps, type ReactNode } from "react";
import { cn } from "@waldo/ui/lib/utils";
import { Button } from "./button";

interface SheetProps {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  /** Close was asked for: the button, Escape or a tap beside the sheet. The caller may refuse. */
  onClose: () => void;
  /** Where focus goes once it is closed; what had it before by default, or when a function finds `null`. */
  finalFocus?: ComponentProps<typeof Dialog.Popup>["finalFocus"];
  className?: string;
  children: ReactNode;
}

/**
 * A modal over the screen: along the bottom edge on a phone, in the middle
 * from 640 px. Focus starts on the title, so a phone's keyboard stays down
 * until a field is tapped, and stays inside until it is closed.
 */
function Sheet({ open, title, description, onClose, finalFocus, className, children }: SheetProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop data-slot="sheet-backdrop" className="fixed inset-0 z-50 bg-black/45" />
        <Dialog.Popup
          data-slot="sheet"
          initialFocus={heading}
          finalFocus={finalFocus}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col gap-4 overflow-y-auto overscroll-contain rounded-t-lg border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] text-foreground outline-none",
            "min-[640px]:inset-x-auto min-[640px]:top-1/2 min-[640px]:bottom-auto min-[640px]:left-1/2 min-[640px]:w-[30rem] min-[640px]:-translate-x-1/2 min-[640px]:-translate-y-1/2 min-[640px]:rounded-lg min-[640px]:pb-5",
            className,
          )}
        >
          <header className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Dialog.Title
                ref={heading}
                tabIndex={-1}
                className="text-xl font-bold break-words outline-none"
              >
                {title}
              </Dialog.Title>
              {description && (
                <Dialog.Description className="text-sm break-words text-muted-foreground">
                  {description}
                </Dialog.Description>
              )}
            </div>
            <Button type="button" variant="ghost" className="-mt-1.5 -mr-2" onClick={onClose}>
              Close
            </Button>
          </header>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export { Sheet };
