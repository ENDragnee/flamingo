"use client";

import { exportAuditEntries } from "@waldo/api-client";
import { useCsvDownload } from "@/shared/csv-download.client";
import { logRefusalOf, type LogQuery } from "../view-models/filters";

/** Downloads the log as CSV, for the filters it is given (EPIC-07/D14). */
export const useDownload = () =>
  useCsvDownload({
    exportFile: (options: { query: LogQuery; parseAs: "blob"; throwOnError: true }) =>
      exportAuditEntries(options),
    fallbackName: "flamingo-audit.csv",
    refusalOf: logRefusalOf,
  });
