import type { ComponentType } from "react";
import { env } from "@/env";
import { getStaff } from "@/server/staff";
import type { RequestBookingFormProps } from "@/shared/request-booking";
import type { RequestReservationFormProps } from "@/shared/request-reservation";
import { Requests } from "./requests.client";

/** The website's requests, for the signed-in person. */
export async function RequestsScreen({
  BookingForm,
  ReservationForm,
}: {
  /** A client component: the inn's booking form. */
  BookingForm: ComponentType<RequestBookingFormProps>;
  /** A client component: the lounge's reservation form. */
  ReservationForm: ComponentType<RequestReservationFormProps>;
}) {
  const staff = await getStaff();
  if (!staff) return null;
  const { handlesRequests: decides, screens } = staff;
  // Both need the same right, and the lounge switched on (EPIC-05/D12).
  const reserves = decides && staff.booksReservations && screens.includes("/reservations");
  return (
    <Requests
      key={staff.id}
      staffId={staff.id}
      // The inn may be off for them while the requests are not (EPIC-08/D15).
      opensBookings={screens.includes("/bookings")}
      may={{
        // The form starts from the room board's dates, and the lists to link
        // from have permissions of their own (EPIC-06/D22, EPIC-05/D12).
        book: decides && screens.includes("/bookings") && screens.includes("/rooms"),
        linkBooking: decides && screens.includes("/bookings"),
        reserve: reserves,
        seesTables: staff.seesTables,
        linkReservation: reserves,
        decline: decides,
      }}
      BookingForm={BookingForm}
      ReservationForm={ReservationForm}
      timeZone={env.VENUE_TIME_ZONE}
    />
  );
}
