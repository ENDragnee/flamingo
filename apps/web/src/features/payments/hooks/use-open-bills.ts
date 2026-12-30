"use client";

import { useQuery } from "@tanstack/react-query";
import { getCurrentDayOptions, getDayClosePreviewOptions } from "@waldo/api-client";

/**
 * Every open bill and tab: what still keeps the day from closing (EPIC-04/D7).
 * `null` while no day is open, `undefined` until they are known.
 */
export function useOpenBills() {
  const day = useQuery(getCurrentDayOptions());
  const isOpen = Boolean(day.data?.data);
  const { data, error } = useQuery({ ...getDayClosePreviewOptions(), enabled: isOpen });
  return {
    bills: day.data && !isOpen ? null : data?.data.openBills,
    // That the day itself can't be read is said by its own section.
    error: data ? null : error,
  };
}
