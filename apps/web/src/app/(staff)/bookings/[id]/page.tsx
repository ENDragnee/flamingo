import type { Metadata } from "next";
import { BookingScreen } from "@/features/front-desk";
import { ScreenGuard } from "@/features/staff-shell";

export const metadata: Metadata = { title: "Booking" };

/** One booking, for whoever has the Bookings screen (FEATURE-0608). */
export default function Page({ params }: PageProps<"/bookings/[id]">) {
  return (
    <ScreenGuard path="/bookings">
      <BookingScreen params={params} />
    </ScreenGuard>
  );
}
