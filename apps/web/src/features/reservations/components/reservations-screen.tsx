import { env } from "@/env";
import { getStaff } from "@/server/staff";
import { seaterOf } from "@/shared/seat-reservation";
import { Reservations } from "./reservations.client";

/** The reservations, for the signed-in person: a waiter's list starts on their own tables. */
export async function ReservationsScreen() {
  const staff = await getStaff();
  if (!staff) return null;
  return (
    <Reservations
      key={staff.id}
      staffId={staff.id}
      // Only this role is given tables (DEC-0035).
      isWaiter={staff.role === "waiter"}
      mayClose={staff.booksReservations}
      maySeat={staff.seatsReservations}
      mayBook={staff.booksReservations}
      seesTables={staff.seesTables}
      seater={seaterOf(staff)}
      timeZone={env.VENUE_TIME_ZONE}
    />
  );
}
