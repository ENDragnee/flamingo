"use client";

import { Button } from "@waldo/ui/components/button";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useReportDownload, type ExportedReport } from "../hooks/use-reports";
import type { ExportQuery } from "../view-models/exceptions";

interface DownloadCsvProps {
  report: ExportedReport;
  /** What the file is asked with: the same dates and filters as the screen. */
  query: ExportQuery;
  /** Said beside the button, when the file has more than the screen. */
  note?: string | undefined;
}

/** "Download CSV" of one report, and what became of it. */
export function DownloadCsv({ report, query, note }: DownloadCsvProps) {
  const { download, pending, saved, refusal, clear } = useReportDownload(report);

  // What was said is about what it was asked with. Next also keeps this
  // screen when it is left, and it is old by then.
  const forget = useRef(clear);
  useEffect(() => {
    forget.current = clear;
  });
  useLayoutEffect(() => () => forget.current(), [query.from, query.to, query.kinds, query.staffId]);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <output className="min-w-0 text-sm font-semibold break-words text-ready">
        {saved && `Downloaded ${saved}.`}
      </output>
      {refusal && (
        <p role="alert" className="text-sm font-medium text-destructive">
          Nothing was downloaded. {refusal.message}
        </p>
      )}
      {note && <span className="text-sm text-muted-foreground">{note}</span>}
      <Button type="button" variant="outline" disabled={pending} onClick={() => download(query)}>
        {/* The space is outside the span: at its start, some would read "CSVof". */}
        {pending ? "Downloading…" : "Download CSV"} <span className="sr-only">of {report}</span>
      </Button>
    </div>
  );
}
