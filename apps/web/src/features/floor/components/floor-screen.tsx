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
      <TableBoard staffId={staff.id} />
      <OpenTabs staffId={staff.id} canOpen={staff.opensTabs} />
    </div>
  );
}
