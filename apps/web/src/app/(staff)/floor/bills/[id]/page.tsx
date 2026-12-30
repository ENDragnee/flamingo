import type { Metadata } from "next";
import { Suspense } from "react";
import { BillScreen } from "@/features/floor";
import { OrderableMenu } from "@/features/menu";
import { TakePayment, VoidBill } from "@/features/payments";

export const metadata: Metadata = { title: "Bill" };

/**
 * One bill, for the waiter or bartender who opened it (FEATURE-0306, task
 * 6.4), with its payment sheet (FEATURE-0402, task 2.8), and void for admin
 * (FEATURE-0405, task 5.2).
 */
export default function Page({ params }: PageProps<"/floor/bills/[id]">) {
  return (
    <Suspense fallback={null}>
      <BillScreen params={params} Menu={OrderableMenu} Payment={TakePayment} Void={VoidBill} />
    </Suspense>
  );
}
