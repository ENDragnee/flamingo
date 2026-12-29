"use client";

import { useQuery } from "@tanstack/react-query";
import { getStationQueueOptions, type Station } from "@waldo/api-client";

/** One station's tickets, oldest first as the server orders them; `undefined` until they are known. */
export function useStationQueue(station: Station) {
  const { data, error } = useQuery(getStationQueueOptions({ path: { station } }));
  return { queue: data?.data, error: data ? null : error };
}
