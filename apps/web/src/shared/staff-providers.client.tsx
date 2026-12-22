"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { configureApiClient } from "@waldo/api-client";
import { useState, type ReactNode } from "react";
import { FeatureFlagsProvider } from "./feature-flags.client";

// The generated client calls the API on the page's own origin, so the
// session cookie goes with every call (ARCH-004).
configureApiClient("/api/v1");

/** What every staff screen runs inside: TanStack Query and the feature flags. */
export function StaffProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        // Reconnecting refetches once through `useLiveRefresh` (ARCH-007 §7),
        // which also redraws the server's part of the page.
        defaultOptions: { queries: { staleTime: 30_000, refetchOnReconnect: false } },
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <FeatureFlagsProvider>{children}</FeatureFlagsProvider>
    </QueryClientProvider>
  );
}
