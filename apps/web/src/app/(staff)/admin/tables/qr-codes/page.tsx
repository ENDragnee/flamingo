import type { Metadata } from "next";
import { ScreenGuard } from "@/features/staff-shell";
import { TableCodesScreen } from "@/features/tables";

export const metadata: Metadata = { title: "QR codes" };

/** Every table's QR code on one print sheet (FEATURE-0811, task 11.2). */
export default function Page() {
  return (
    <ScreenGuard path="/admin/tables">
      <TableCodesScreen />
    </ScreenGuard>
  );
}
