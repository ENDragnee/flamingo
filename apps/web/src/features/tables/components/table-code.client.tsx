"use client";

import { Button } from "@waldo/ui/components/button";
import { Sheet } from "@waldo/ui/components/sheet";
import { cn } from "@waldo/ui/lib/utils";
import { useRef, type ReactNode } from "react";
import { useFreshDrawing } from "../hooks/use-fresh-drawing";
import { useReplaceCode } from "../hooks/use-replace-code";
import type { CodeState } from "../view-models/table-codes";
import { CodeBar, CodesComing } from "./code-bar.client";

interface TableCodeProps {
  /** The table as the server drew it. */
  table: CodeState;
  drawnAt: string;
  /** Its code, drawn on the server. */
  children: ReactNode;
}

/** One table's code, with "Replace code" (EPIC-08/D19, D22). */
export function TableCode({ table, drawnAt, children }: TableCodeProps) {
  const fresh = useFreshDrawing(drawnAt);
  const {
    asking,
    ask,
    cancel,
    confirm,
    checkAgain,
    pending,
    refusal,
    outcome,
    waiting,
    showsCode,
  } = useReplaceCode(table);
  const note = useRef<HTMLDivElement>(null);
  const ready = fresh && showsCode;

  return (
    <div className="flex flex-col gap-4 print:block">
      <CodeBar text={`The code for table ${table.label}`} print="Print code" ready={ready}>
        <Button type="button" variant="outline" disabled={!ready || pending} onClick={ask}>
          Replace code
        </Button>
      </CodeBar>
      {outcome && (
        <div
          ref={note}
          tabIndex={-1}
          role={outcome.kind === "known" && outcome.good ? "status" : "alert"}
          className={cn(
            "flex flex-wrap items-center gap-3 rounded-lg border px-5 py-4 font-medium wrap-anywhere outline-none print:hidden",
            outcome.kind === "known" && outcome.good
              ? "border-ready bg-ready-soft"
              : "border-waiting bg-waiting-soft",
          )}
        >
          <p>{outcome.text}</p>
          {outcome.kind === "unknown" && (
            <Button type="button" variant="outline" disabled={pending} onClick={checkAgain}>
              {pending ? "Checking…" : "Check again"}
            </Button>
          )}
        </div>
      )}
      {ready && children}
      {(!fresh || waiting) && <CodesComing text="Loading the code…" />}

      <Sheet
        open={asking !== null}
        title="Replace code"
        onClose={cancel}
        // What became of it is said in the note, which is there once the sheet has closed.
        finalFocus={() => note.current}
      >
        <p className="wrap-anywhere">
          The printed code for {asking?.label ?? table.label} will stop working. Replace it?
        </p>
        <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
          {refusal}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={pending}
            className="bg-destructive text-on-tone hover:bg-destructive hover:brightness-110"
            onClick={confirm}
          >
            {pending ? "Replacing…" : "Replace it"}
          </Button>
          <Button type="button" variant="ghost" disabled={pending} onClick={cancel}>
            Cancel
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
