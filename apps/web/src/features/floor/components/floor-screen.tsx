import { env } from "@/env";
import { getStaff } from "@/server/staff";
import { GuestCalls } from "./guest-calls.client";
import { OpenTabs } from "./open-tabs.client";
import { TableBoard } from "./table-board.client";

/** The waiter's screen, for the signed-in person: what is theirs depends on who looks. */
export async function FloorScreen() {
  const staff = await getStaff();
  if (!staff) return null;
  return (
    <div className="flex flex-col gap-6">
      {staff.attendsCalls && <GuestCalls staffId={staff.id} />}
      <TableBoard
        staffId={staff.id}
        // Gone with the `lounge` flag, as the screen is (EPIC-05/D12).
        showsReservations={staff.screens.includes("/reservations")}
        timeZone={env.VENUE_TIME_ZONE}
      />
      <OpenTabs staffId={staff.id} canOpen={staff.opensTabs} />
    </div>
  );
}
