"use client";

import type { ReactNode } from "react";
import { useFreshDrawing } from "../hooks/use-fresh-drawing";
import { plural } from "../view-models/tables-admin";
import { CodeBar, CodesComing } from "./code-bar.client";

interface CodeSheetProps {
  drawnAt: string;
  count: number;
  /** The codes, drawn on the server. */
  children: ReactNode;
}

/** The print sheet: as many codes beside each other as the paper is wide, three on A4. */
export function CodeSheet({ drawnAt, count, children }: CodeSheetProps) {
  const fresh = useFreshDrawing(drawnAt);
  return (
    <div className="flex flex-col gap-4 print:block">
      <CodeBar
        text={`${plural(count, "code")}, one for each table. Cut them out and put each on its own table.`}
        print="Print"
        ready={fresh}
      />
      {fresh ? (
        <section
          aria-label="Codes to print"
          className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,14.5rem),1fr))] gap-4 print:grid-cols-[repeat(auto-fill,minmax(56mm,1fr))] print:gap-[5mm]"
        >
          {children}
        </section>
      ) : (
        <CodesComing text="Loading the codes again…" />
      )}
    </div>
  );
}
