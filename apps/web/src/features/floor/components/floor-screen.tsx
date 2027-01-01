import type { ComponentType } from "react";
import { env } from "@/env";
import { getStaff } from "@/server/staff";
import { seaterOf, type SeatReservationProps } from "@/shared/seat-reservation";
import { GuestCalls } from "./guest-calls.client";
import { OpenTabs } from "./open-tabs.client";
import { TableBoard } from "./table-board.client";

/** The waiter's screen, for the signed-in person: what is theirs depends on who looks. */
export async function FloorScreen({
  Seat,
}: {
  /** The reservations slice's `SeatReservation`, from the route: slices don't import each other. */
  Seat: ComponentType<SeatReservationProps>;
}) {
  const staff = await getStaff();
  if (!staff) return null;
  // Gone with the `lounge` flag, as the screen is (EPIC-05/D12).
  const showsReservations = staff.screens.includes("/reservations");
  return (
    <div className="flex flex-col gap-6">
      {staff.attendsCalls && <GuestCalls staffId={staff.id} />}
      <TableBoard
        staffId={staff.id}
        showsReservations={showsReservations}
        seater={showsReservations && staff.seatsReservations ? seaterOf(staff) : null}
        Seat={Seat}
        timeZone={env.VENUE_TIME_ZONE}
      />
      <OpenTabs staffId={staff.id} canOpen={staff.opensTabs} />
    </div>
  );
}
