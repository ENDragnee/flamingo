import { guestFlags } from "@/server/feature-flags";
import { SiteSettings } from "./site-settings.client";

/** The guest page's details, and whether guests may send requests: the flag as a guest has it (EPIC-08/D7). */
export async function SiteSettingsScreen() {
  const { requests } = await guestFlags();
  return <SiteSettings requestsOn={requests} />;
}
