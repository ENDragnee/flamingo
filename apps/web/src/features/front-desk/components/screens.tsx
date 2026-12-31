import { env } from "@/env";
import { getStaff } from "@/server/staff";
import { Booking } from "./booking.client";
import { Bookings } from "./bookings.client";
import { RoomBoard } from "./room-board.client";

/** The room board. Its bookings open only for someone who has the Bookings screen. */
export async function RoomBoardScreen() {
  const staff = await getStaff();
  if (!staff) return null;
  return (
    <RoomBoard
      key={staff.id}
      staffId={staff.id}
      opensBookings={staff.screens.includes("/bookings")}
    />
  );
}

export async function BookingsScreen() {
  const staff = await getStaff();
  if (!staff) return null;
  return <Bookings key={staff.id} staffId={staff.id} />;
}

/** One booking at its own address, with its folio for whoever may see it (EPIC-06/D22). */
export async function BookingScreen({ params }: { params: Promise<{ id: string }> }) {
  const staff = await getStaff();
  const { id } = await params;
  if (!staff) return null;
  return (
    <Booking
      key={id}
      id={id}
      staffId={staff.id}
      {...(staff.managesFolios && { folio: { timeZone: env.VENUE_TIME_ZONE } })}
    />
  );
}
