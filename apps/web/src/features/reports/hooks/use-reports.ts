"use client";

import { useQuery, type QueryKey } from "@tanstack/react-query";
import {
  exportRevenueReport,
  exportTipsReport,
  getCurrentDayOptions,
  getRevenueReport,
  getRevenueReportQueryKey,
  getTipsReport,
  getTipsReportQueryKey,
} from "@waldo/api-client";
import { localDateOf } from "@waldo/shared";
import { useCsvDownload } from "@/shared/csv-download.client";
import type { Dates } from "@/shared/date-range";
import { NOT_LIVE } from "@/shared/own-pace.client";
import { useNow } from "@/shared/use-now.client";
import { isRefused, reportRefusalOf } from "../view-models/report";

/**
 * The current business date, which the presets count from (EPIC-07/D3): the
 * open day's, or the venue's calendar date with none open. The API tells the
 * open day only to whoever opens days or bills, or approves rounds. Admin does
 * all of them; for anyone else it is the calendar date, and `guessed` says so.
 */
export function useBusinessDate(timeZone: string) {
  const today = localDateOf(new Date(useNow()), timeZone);
  const { data, error, refetch } = useQuery({
    ...getCurrentDayOptions(),
    retry: (failures, reason) => !isRefused(reason) && failures < 3,
  });
  const guessed = !data && isRefused(error);
  return {
    /** `null` until it is known. */
    current: data ? (data.data?.businessDate ?? today) : guessed ? today : null,
    guessed,
    failed: error !== null && !data && !guessed,
    retry: () => void refetch(),
  };
}

/**
 * A report, read when it is opened or asked for again. It is not live
 * (EPIC-07/D7): a year takes about 2 seconds, too much for every signal. One
 * that took too long is not sent again by itself, as it would only take as
 * long again.
 */
function useReport<T>(options: {
  queryKey: QueryKey;
  queryFn: (context: { signal: AbortSignal }) => Promise<T>;
  enabled: boolean;
}) {
  const { data, error, refetch, isFetching } = useQuery({
    ...options,
    meta: NOT_LIVE,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
  return {
    report: isRefused(error) ? undefined : data,
    refusal: error && !isFetching ? reportRefusalOf(error, "Couldn't load the report.") : null,
    reading: isFetching,
    read: () => void refetch(),
  };
}

/** What is asked while the dates are not known; it is never sent. */
const NO_DATES: Dates = { from: "", to: "" };

/** Next keeps the query cache when someone else signs in, so answers are cached under the person's id. */
export function useRevenue(dates: Dates | null, staffId: string) {
  const query = dates ?? NO_DATES;
  return useReport({
    queryKey: [...getRevenueReportQueryKey({ query }), staffId],
    queryFn: async ({ signal }) =>
      (await getRevenueReport({ query, signal, throwOnError: true })).data.data,
    enabled: dates !== null,
  });
}

export function useTips(dates: Dates | null, staffId: string) {
  const query = dates ?? NO_DATES;
  return useReport({
    queryKey: [...getTipsReportQueryKey({ query }), staffId],
    queryFn: async ({ signal }) =>
      (await getTipsReport({ query, signal, throwOnError: true })).data.data,
    enabled: dates !== null,
  });
}

type ExportOptions = { query: Dates; parseAs: "blob"; throwOnError: true };

const EXPORTS = {
  revenue: (options: ExportOptions) => exportRevenueReport(options),
  tips: (options: ExportOptions) => exportTipsReport(options),
};
export type ExportedReport = keyof typeof EXPORTS;

/** Downloads one of the reports as CSV (EPIC-07/D14). */
export const useReportDownload = (report: ExportedReport) =>
  useCsvDownload({
    exportFile: EXPORTS[report],
    fallbackName: `flamingo-${report}.csv`,
    refusalOf: reportRefusalOf,
  });
