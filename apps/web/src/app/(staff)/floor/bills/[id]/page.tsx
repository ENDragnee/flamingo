import type { Metadata } from "next";
import { Suspense } from "react";
import { BillScreen } from "@/features/floor";
import { OrderableMenu } from "@/features/menu";

export const metadata: Metadata = { title: "Bill" };

/** One bill, for the waiter or bartender who opened it (FEATURE-0306, task 6.4). */
export default function Page({ params }: PageProps<"/floor/bills/[id]">) {
  return (
    <Suspense fallback={null}>
      <BillScreen params={params} Menu={OrderableMenu} />
    </Suspense>
  );
}
