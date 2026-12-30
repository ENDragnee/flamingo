"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { exportAuditEntries, listAuditEntriesQueryKey } from "@waldo/api-client";
import { fileNameOf, logRefusalOf, type LogQuery } from "../view-models/filters";

function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // The browser reads it after the click, so not at once.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Downloads the log as CSV (EPIC-07/D14). It is fetched, not opened as a
 * link, so that a refusal is said on the screen. The API writes each download
 * in the log, so the list is read again.
 */
export function useDownload() {
  const queryClient = useQueryClient();
  const { mutate, reset, isPending, data, error, variables } = useMutation({
    mutationFn: async (query: LogQuery) => {
      const { data: file, response } = await exportAuditEntries({
        query,
        // As text, the byte-order mark that spreadsheets need would be lost.
        parseAs: "blob",
        throwOnError: true,
      });
      const name = fileNameOf(response.headers.get("content-disposition"));
      saveFile(file as unknown as Blob, name);
      return name;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listAuditEntriesQueryKey() });
    },
  });
  return {
    download: (query: LogQuery) => mutate(query),
    pending: isPending,
    /** The saved file's name. */
    saved: data ?? null,
    /** The filters the last one was asked with. */
    asked: variables,
    refusal: error ? logRefusalOf(error, "Try again.") : null,
    /** Forgets what the last one came to; one still running has yet to say. */
    clear: () => {
      if (!isPending) reset();
    },
  };
}
