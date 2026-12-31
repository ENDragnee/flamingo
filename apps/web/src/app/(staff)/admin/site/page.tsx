import type { Metadata } from "next";
import { SiteSettingsScreen } from "@/features/site-settings";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Guest page" };

/** What the public site says about Flamingo, for admin (FEATURE-0811, task 11.1). */
export default function Page() {
  return (
    <ScreenGuard path="/admin/site">
      <SiteSettingsScreen />
    </ScreenGuard>
  );
}
