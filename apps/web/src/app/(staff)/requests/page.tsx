import type { Metadata } from "next";
import { RequestsScreen } from "@/features/requests";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Requests" };

/** The website's booking requests, for front desk and admin (FEATURE-0810). */
export default function Page() {
  return (
    <ScreenGuard path="/requests">
      <RequestsScreen />
    </ScreenGuard>
  );
}
