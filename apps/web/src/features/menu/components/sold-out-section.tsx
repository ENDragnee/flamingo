import type { Station } from "@waldo/api-client";
import { getStaff } from "@/server/staff";
import { SoldOutList } from "./sold-out-list.client";

/**
 * The sold-out list on a station's screen, or with no `station` on the
 * cashier's (FEATURE-0208, task 8.3). It lists only what the signed-in person
 * may mark, and nothing at all for someone who may mark nothing here.
 */
export async function SoldOutSection({ station }: { station?: Station }) {
  const staff = await getStaff();
  const stations = (staff?.soldOutStations ?? []).filter(
    (allowed) => station === undefined || allowed === station,
  );
  return stations.length > 0 ? <SoldOutList stations={stations} /> : null;
}
