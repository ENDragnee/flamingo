import { getStaff } from "@/server/staff";
import { OpenTabs } from "./open-tabs.client";

/**
 * The open tabs on the bar's screen, between its tickets and its sold-out
 * list (FEATURE-0306, task 6.8): bartenders have no `/floor`. Nothing at all
 * for someone who may not open tabs.
 */
export async function OpenTabsSection() {
  const staff = await getStaff();
  if (!staff?.opensTabs) return null;
  return (
    <div className="mt-6 mb-6">
      <OpenTabs staffId={staff.id} canOpen />
    </div>
  );
}
