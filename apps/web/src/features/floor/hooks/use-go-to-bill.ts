"use client";

import { useRouter } from "next/navigation";
import { useOneAtATime } from "./use-one-at-a-time";

/**
 * Finds a bill, then goes to its screen. It stays `pending` until that
 * screen is there, and a second tap before then does nothing. `find` answers
 * the bill's id, or `null` to stay here.
 */
export function useGoToBill() {
  const router = useRouter();
  const { run, pending } = useOneAtATime();
  return {
    pending,
    go: (find: () => Promise<string | null>) =>
      run(async (startTransition) => {
        const id = await find();
        // React loses the transition at an `await`, so the navigation joins it again.
        if (id) startTransition(() => router.push(`/floor/bills/${id}`));
      }),
  };
}
