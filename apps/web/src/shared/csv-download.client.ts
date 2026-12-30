"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { listAuditEntriesQueryKey } from "@waldo/api-client";
import type { ReadRefusal } from "./read-refusal";

/** The name the server gave the file. */
export const fileNameOf = (disposition: string | null, otherwise: string): string =>
  /filename="([^"]+)"/.exec(disposition ?? "")?.[1] ?? otherwise;

function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // The browser reads it after the click, so not at once.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

interface CsvDownload<Q, F extends string> {
  /** The API client's call for the file. */
  exportFile: (options: {
    query: Q;
    parseAs: "blob";
    throwOnError: true;
  }) => Promise<{ data: unknown; response: Response }>;
  /** The file's name when the server gave none. */
  fallbackName: string;
  refusalOf: (error: unknown, otherwise: string) => ReadRefusal<F>;
}

/**
 * Downloads an export as CSV (EPIC-07/D14). It is fetched, not opened as a
 * link, so that a refusal is said on the screen. The API writes each download
 * in the activity log, so the log is read again.
 */
export function useCsvDownload<Q, F extends string>({
  exportFile,
  fallbackName,
  refusalOf,
}: CsvDownload<Q, F>) {
  const queryClient = useQueryClient();
  const { mutate, reset, isPending, data, error, variables } = useMutation({
    mutationFn: async (query: Q) => {
      const { data: file, response } = await exportFile({
        query,
        // As text, the byte-order mark that spreadsheets need would be lost.
        parseAs: "blob",
        throwOnError: true,
      });
      const name = fileNameOf(response.headers.get("content-disposition"), fallbackName);
      saveFile(file as Blob, name);
      return name;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listAuditEntriesQueryKey() });
    },
  });
  return {
    download: (query: Q) => mutate(query),
    pending: isPending,
    /** The saved file's name. */
    saved: data ?? null,
    /** The filters the last one was asked with. */
    asked: variables,
    refusal: error ? refusalOf(error, "Try again.") : null,
    /** Forgets what the last one came to; one still running has yet to say. */
    clear: () => {
      if (!isPending) reset();
    },
  };
}
