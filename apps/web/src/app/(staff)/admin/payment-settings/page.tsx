import type { Metadata } from "next";
import { PaymentSettings } from "@/features/payment-admin";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Payment settings" };

/** The discount limit and the provider of each method (FEATURE-0410, task 10.10). */
export default function Page() {
  return (
    <ScreenGuard path="/admin/payment-settings">
      <PaymentSettings />
    </ScreenGuard>
  );
}
