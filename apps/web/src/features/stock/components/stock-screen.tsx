import { env } from "@/env";
import { getStaff } from "@/server/staff";
import { StockList } from "./stock-list.client";

/** The stock of the stations the signed-in person may see, and what they may do with it (EPIC-09/D10, D22). */
export async function StockScreen() {
  const staff = await getStaff();
  return (
    <StockList
      stations={staff?.stockStations ?? []}
      may={{
        wasteStations: staff?.wasteStations ?? [],
        receives: staff?.receivesStock ?? false,
        counts: staff?.countsStock ?? false,
        manages: staff?.managesStock ?? false,
      }}
      timeZone={env.VENUE_TIME_ZONE}
    />
  );
}
