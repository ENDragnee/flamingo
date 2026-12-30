import type { Metadata } from "next";
import { PaymentReviewScreen } from "@/features/payment-admin";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Payment review" };

/** Payments entered by hand and overpayments, for admin to check (FEATURE-0410, task 10.10). */
export default function Page() {
  return (
    <ScreenGuard path="/admin/payments">
      <PaymentReviewScreen />
    </ScreenGuard>
  );
}
