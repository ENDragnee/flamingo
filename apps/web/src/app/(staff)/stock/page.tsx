import type { Metadata } from "next";
import { ScreenGuard } from "@/features/staff-shell";
import { StockScreen } from "@/features/stock";

export const metadata: Metadata = { title: "Stock" };

/** The bar's and the kitchen's stock, for each station and admin (FEATURE-0908, task 8.1), on `/api/v1/stock/items`. */
export default function Page() {
  return (
    <ScreenGuard path="/stock">
      <StockScreen />
    </ScreenGuard>
  );
}
