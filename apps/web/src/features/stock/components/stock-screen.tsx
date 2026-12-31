import { getStaff } from "@/server/staff";
import { StockList } from "./stock-list.client";

/** The stock of the stations the signed-in person may see (EPIC-09/D10, D22). */
export async function StockScreen() {
  const staff = await getStaff();
  return <StockList stations={staff?.stockStations ?? []} />;
}
