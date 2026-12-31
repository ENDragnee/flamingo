import type { Metadata } from "next";
import { ScreenGuard } from "@/features/staff-shell";
import { TableCodeScreen } from "@/features/tables";

export const metadata: Metadata = { title: "QR code" };

/** One table's QR code, to print or replace (FEATURE-0811, task 11.2). */
export default function Page({ params }: PageProps<"/admin/tables/qr-codes/[id]">) {
  return (
    <ScreenGuard path="/admin/tables">
      <TableCodeScreen params={params} />
    </ScreenGuard>
  );
}
