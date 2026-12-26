import type { Metadata } from "next";
import { FeatureFlagsScreen } from "@/features/feature-flags";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Features" };

/** Feature flags for admin (FEATURE-0108, task 8.6), on `/api/v1/feature-flags`. */
export default function Page() {
  return (
    <ScreenGuard path="/admin/flags">
      <FeatureFlagsScreen />
    </ScreenGuard>
  );
}
