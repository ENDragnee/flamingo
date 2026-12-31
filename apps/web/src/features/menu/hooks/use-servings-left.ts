"use client";

import { useQuery } from "@tanstack/react-query";
import { getServingsLeftOptions } from "@waldo/api-client";
import { leftByServe, NOT_TRACKED, type LeftByServe } from "../view-models/servings-left";

/**
 * How many of each tracked serve can still be made (EPIC-09/D4), read beside
 * the menu, which stays one cached copy. It is read on every live signal, as
 * the bill is: at most once every 3 seconds would show a pour too late
 * (EPIC-09/D17). Nothing is known until it is read, nor once a read fails,
 * the first of its tries included: an old "None left" must not stop an order.
 */
export function useServingsLeft(): LeftByServe {
  const { data, error, failureCount } = useQuery({
    ...getServingsLeftOptions(),
    // Read whenever the screen is shown: not everyone hears every change.
    staleTime: 0,
  });
  return data && !error && failureCount === 0 ? leftByServe(data.data) : NOT_TRACKED;
}
