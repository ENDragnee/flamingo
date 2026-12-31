"use client";

import { Button, buttonVariants } from "@waldo/ui/components/button";
import Link from "next/link";
import type { ReactNode } from "react";
import { SETUP_BUTTON_CLASSES } from "@/shared/panel-form.client";

export const BackToTables = () => (
  <Link href="/admin/tables" className={buttonVariants({ variant: "outline" })}>
    Back to tables
  </Link>
);

interface CodeBarProps {
  text: string;
  /** What "Print" is called here. */
  print: string;
  /** False while there is no code on the page that is sure to work. */
  ready: boolean;
  children?: ReactNode;
}

/** What is above the codes on the screen, and never on paper. */
export function CodeBar({ text, print, ready, children }: CodeBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 print:hidden">
      <p className="min-w-0 wrap-anywhere text-muted-foreground">{text}</p>
      <div className="flex flex-wrap gap-2 min-[640px]:ml-auto">
        <BackToTables />
        {children}
        <Button
          type="button"
          disabled={!ready}
          className={SETUP_BUTTON_CLASSES}
          onClick={() => window.print()}
        >
          {print}
        </Button>
      </div>
    </div>
  );
}

/** In the code's place while the server draws it again. */
export function CodesComing({ text }: { text: string }) {
  return (
    <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground print:hidden">
      {text}
    </p>
  );
}
